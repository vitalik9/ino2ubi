/* Narrow content-comparison checks over the same local C++ grammar as Quick Fix. */
(function (root) {
  'use strict';

  const code = 'PLATFORM-CSTRING-COMPARISON';
  const scopes = new Set(['translation_unit', 'compound_statement', 'function_definition', 'for_statement',
    'for_range_loop', 'if_statement', 'while_statement', 'switch_statement', 'catch_clause',
    'namespace_definition', 'field_declaration_list', 'lambda_expression']);
  const declarations = new Set(['declaration', 'field_declaration', 'parameter_declaration',
    'optional_parameter_declaration', 'function_definition', 'for_range_loop']);
  const runtime = new Set(['binary_expression', 'parenthesized_expression', 'conditional_expression', 'condition_clause',
    'unary_expression', 'return_statement', 'expression_statement', 'init_declarator', 'declaration', 'if_statement',
    'for_statement', 'while_statement', 'do_statement', 'compound_statement', 'else_clause']);
  const textOf = (node, source) => source.slice(node.startIndex, node.endIndex);
  const field = (node, name) => node?.childForFieldName(name);

  function scopeOf(node) {
    for (let parent = node.parent; parent; parent = parent.parent)
      if (scopes.has(parent.type)) return parent;
  }

  function declarationsAt(tree, source, literals) {
    const symbols = new Map(), comparisons = [];
    const literal = node => {
      if (!node) return;
      const entry = node.type === 'string_literal' && literals.get(node.startIndex);
      if (entry && entry.end === node.endIndex) return entry;
      if (node.type !== 'concatenated_string') return;
      const parts = node.namedChildren.map(literal);
      if (parts.length && parts.every(Boolean))
        return { valid: parts.every(part => part.valid), maxBytes: parts.reduce((sum, part) => sum + part.maxBytes, 0) };
    };
    function save(name, scope, cString = false, valid = false, array = false, topLevelString = false) {
      const key = textOf(name, source);
      if (!symbols.has(key)) symbols.set(key, []);
      symbols.get(key).push({ start: name.startIndex, scope, cString, valid, array, topLevelString });
    }
    function record(node, declarator) {
      const raw = declarator.type === 'init_declarator' ? field(declarator, 'declarator') : declarator;
      let name = raw;
      while (field(name, 'declarator')) name = field(name, 'declarator');
      const scope = node.type === 'for_range_loop' ? node : scopeOf(node);
      if (!scope) return;
      if (name?.type === 'structured_binding_declarator') {
        for (const child of name.namedChildren.filter(item => item.type === 'identifier')) save(child, scope);
        return;
      }
      if (!['identifier', 'field_identifier'].includes(name?.type)) return;
      const prefix = maskComments(source.slice(node.startIndex, field(node, 'declarator').startIndex));
      const inner = field(raw, 'declarator');
      let cString = false, valid = false, array = false;
      if (/^\s*(?:(?:static|constexpr|const|extern)\s+)*char(?:\s+const)?\s*$/.test(prefix) &&
          ['array_declarator', 'pointer_declarator'].includes(raw.type) && inner?.type === 'identifier') {
        cString = true;
        array = raw.type === 'array_declarator';
        const immutable = (array ? /\b(?:const|constexpr)\b/ : /\bconst\b/).test(prefix);
        const initial = literal(field(declarator, 'value'));
        const size = field(raw, 'size');
        const bound = size && textOf(size, source);
        const immutableSlot = array ? !size || (/^[1-9]\d*$/.test(bound) && Number(bound) > initial?.maxBytes) :
          /\bconstexpr\b/.test(prefix) || /\bconst\b/.test(maskComments(source.slice(raw.startIndex, inner.startIndex)));
        valid = node.type === 'declaration' && immutable && immutableSlot && initial?.valid;
      }
      const topLevelString = scope.type === 'translation_unit' && raw.type === 'identifier' && prefix.trim() === 'String';
      save(name, scope, cString, valid, array, topLevelString);
    }
    const pending = [tree];
    while (pending.length) {
      const node = pending.pop();
      if (declarations.has(node.type))
        node.children.forEach((child, index) => {
          if (node.fieldNameForChild(index) === 'declarator') record(node, child);
        });
      if (node.type === 'enumerator') {
        const name = field(node, 'name'), scope = scopeOf(node);
        if (name && scope) save(name, scope);
      }
      if (node.type === 'binary_expression' && ['==', '!='].includes(field(node, 'operator')?.type)) comparisons.push(node);
      pending.push(...node.namedChildren);
    }
    return { symbols, comparisons, literal };
  }

  function runtimePosition(node, source) {
    for (let child = node.parent; child; child = child.parent) {
      if (child.type === 'function_definition') {
        const body = field(child, 'body');
        return body && node.startIndex > body.startIndex &&
          !/\b(?:constexpr|consteval)\b/.test(maskNonCode(source.slice(child.startIndex, body.startIndex)));
      }
      if (!runtime.has(child.type)) return false;
      if (child.type === 'declaration' || child.type === 'if_statement') {
        const end = child.type === 'if_statement' ? field(child, 'condition')?.startIndex : field(child, 'declarator')?.startIndex;
        if (/\b(?:constexpr|constinit|static)\b/.test(maskNonCode(source.slice(child.startIndex, end)))) return false;
      }
    }
    return false;
  }

  function inspect(source, profile, { definite = source, completeScope = false, legacyStringParameters } = {}) {
    if (!/[!=]=/.test(definite) || !definite.includes('"')) return [];
    const tokens = Array.from(cppLexemes(definite));
    const literals = new Map(tokens.filter(token => token.kind === 'literal' && token.text.startsWith('"')).map(token =>
      [token.pos, { end: token.pos + token.text.length,
        valid: /^"(?:[^"\\\r\n\x00]|\\[\\'"?abfnrtv])*"$/.test(token.text),
        maxBytes: new TextEncoder().encode(token.text.slice(1,-1)).length }]));
    if (!literals.size) return [];
    const header = root.ino2ubiLibraryAudit.comparisonHeader(source, profile, completeScope);
    return root.ino2ubiSyntax.withTree(definite, tree => {
      const { symbols, comparisons, literal } = declarationsAt(tree, definite, literals);
      const clean = maskNonCode(definite);
      function operand(node) {
        if (node?.type === 'parenthesized_expression' && node.namedChildren.length === 1)
          return operand(node.namedChildren[0]);
        const value = literal(node);
        if (value) return { cString: true, valid: value.valid, literal: true };
        if (node?.type !== 'identifier') return {};
        const name = textOf(node, definite);
        const candidates = (symbols.get(name) || []).filter(item =>
          item.start < node.startIndex && item.scope.startIndex <= node.startIndex && item.scope.endIndex > node.endIndex);
        candidates.sort((a, b) => b.scope.startIndex - a.scope.startIndex || b.start - a.start);
        const candidate = candidates[0] || {};
        // Unmodeled bindings in class bodies and lambdas can shadow a global.
        for (let owner = node.parent; owner; owner = owner.parent)
          if (['lambda_expression','field_declaration_list','struct_specifier','class_specifier','template_declaration'].includes(owner.type)) return {};
        // A reconstructed legacy parameter has a synthetic String declaration.
        // The UBL emits its quoted value at each reference.
        if (candidate.topLevelString && legacyStringParameters?.has(name))
          return { cString: true, valid: true, literal: true, substituted: true };
        return candidate;
      }
      return comparisons.sort((a, b) => a.startIndex - b.startIndex).flatMap(node => {
        const left = field(node, 'left'), right = field(node, 'right'), op = field(node, 'operator');
        const a = operand(left), b = operand(right);
        // Bare pointer/pointer comparisons can deliberately test identity.
        const withLiteral = a.literal || b.literal;
        if (!a.cString || !b.cString || (!withLiteral && !(a.array && b.array && a.start !== b.start))) return [];
        const operator = op.type;
        const proven = withLiteral && a.valid && b.valid && header && runtimePosition(node, definite) && !symbols.has('strcmp') &&
          !/\b(?:asm|using)\b/.test(clean);
        const edit = (start, end, after) => ({ start, end, before: source.slice(start, end), after });
        const separator = source.slice(left.endIndex, right.startIndex);
        const comma = /^[ \t]*(?:==|!=)[ \t]*$/.test(separator) ?
          edit(left.endIndex, right.startIndex, ', ') : edit(op.startIndex, op.endIndex, ',');
        const edits = proven ? [
          ...(header.include ? [header.include] : []),
          edit(left.startIndex, left.startIndex, '(' + header.name + '('),
          comma,
          edit(right.endIndex, right.endIndex, ') ' + operator + ' 0)')
        ] : null;
        return [{ code, source, offset: op.startIndex, severity: 'warning',
          message: a.substituted || b.substituted ?
            'После подстановки строкового параметра FLProg оператор ' + operator + ' сравнивает адреса C-строк.' :
            'Оператор ' + operator + ' сравнивает адреса C-строк.',
          advice: edits ? 'Для сравнения содержимого используйте strcmp(a, b) ' + operator + ' 0.' :
            'Если требуется сравнение содержимого, проверьте ненулевые указатели и завершающий NUL, затем используйте strcmp(a, b) ' + operator + ' 0.',
          edits }];
      });
    }) || [];
  }

  root.ino2ubiCStringCheck = Object.freeze({ code, inspect });
})(window);
