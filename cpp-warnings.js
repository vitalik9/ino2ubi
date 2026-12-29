/* Local checks on the existing C++ tree. Offsets always refer to editor text. */
(function (root) {
  'use strict';

  const variable = 'CPP-UNUSED-VARIABLE', parameter = 'CPP-UNUSED-PARAMETER';
  const indentation = 'CPP-MISLEADING-INDENTATION';
  const codes = new Set([variable, parameter, indentation]);
  const fixable = code => code === variable || code === parameter;
  const identifiers = source => Array.from(cppLexemes(source))
    .filter(token => !token.kind && /^[A-Za-z_]\w*$/.test(token.text));
  const field = (node, name) => node?.childForFieldName(name);
  const lineStart = (source, offset) => offset ? source.lastIndexOf('\n', offset - 1) + 1 : 0;
  const leading = (source, offset) => /^[ \t]*/.exec(source.slice(lineStart(source, offset)))[0];
  const lineIndent = (source, offset) => {
    const prefix = source.slice(lineStart(source, offset), offset);
    return /^[ \t]*$/.test(prefix) ? prefix : null;
  };

  function wrapped(source, section, suffix = '') {
    const body = section === 'setup' || section === 'loop';
    const prefix = body ? 'void i2u_warning_body() {\n' : '';
    return { prefix, text: prefix + source + suffix + (body ? '\n}' : '') };
  }

  function nameOf(declarator) {
    if (declarator?.type === 'identifier') return declarator;
    if (['pointer_declarator', 'reference_declarator', 'init_declarator'].includes(declarator?.type))
      return nameOf(field(declarator, 'declarator') || declarator.namedChildren.at(-1));
  }

  function insert(source, offset, after) {
    return { start: offset, end: offset, before: source.slice(offset, offset), after };
  }

  function inspect(source, { definite = source, section, suffix, macroSource = '', relatedSource = '',
    optionalSource = '', allowRemoval = false, parameterTypes, requiredCallbacks = [] } = {}) {
    const directives = cppDirectives(source);
    const macros = [...directives, ...cppDirectives(macroSource), ...cppDirectives(relatedSource), ...cppDirectives(optionalSource)];
    const definitions = macros.filter(directive => directive.kind === 'define');
    const macroNames = new Set(definitions.flatMap(directive => identifiers(directive.raw).map(token => token.text)));
    const defined = new Set(definitions.map(directive => /^\s*#\s*define\s+(\w+)/.exec(directive.raw)?.[1]));
    const opaqueMacro = definitions.some(directive => /##/.test(directive.raw));
    const references = identifiers(source);
    const related = new Set(identifiers(relatedSource).map(token => token.text));
    const optional = new Set(identifiers(optionalSource).map(token => token.text));
    const { prefix, text } = wrapped(definite, section, suffix);
    const length = prefix.length;
    const at = node => node.startIndex - length, end = node => node.endIndex - length;
    const slice = node => node ? source.slice(at(node), end(node)) : '';
    const inSource = node => node && at(node) >= 0 && end(node) <= source.length;
    const uses = (name, first, last) => references.some(token => token.text === slice(name) &&
      token.pos >= first && token.pos < last && token.pos !== at(name));
    const lint = [];

    function add(code, name, edits, conditional = false, guard) {
      const local = code === variable;
      const subject = local ? 'Локальная переменная' : 'Параметр функции';
      const reason = edits?.[0].before ? 'Оставить вызов с теми же аргументами, убрав только присваивание результата того же скалярного типа.' :
        'Отметить использование через (void), сохранив ' + (local ? 'объявление и вычисление.' : 'сигнатуру и тело функции.');
      lint.push({ code, offset: at(name), endOffset: end(name), severity: 'warning',
        message: subject + ' «' + slice(name) + '» ' + (conditional ? 'используется только в дополнительной нативной ветке.' :
          'не используется в доступной области C++.'),
        advice: edits ? reason : 'Проверьте область действия, макросы и условные ветки. При необходимости явно отметьте использование.',
        edits, reason, guard });
    }

    function inspectTree(tree) {
      const functions = tree.namedChildren.filter(node => node.type === 'function_definition');
      const context = maskNonCode([source, macroSource, relatedSource, optionalSource].join('\n'));
      const knownClasses = new Set([...context.matchAll(/\b(?:class|struct)\s+(\w+)\s*[:{]/g)].map(match => match[1]));
      const aliasNames = new Set([...context.matchAll(/\busing\s+(\w+)\s*=|\btypedef\b[^;{}]*?\b(\w+)\s*;/g)]
        .map(match => match[1] || match[2]));
      const callSites = new Set();
      function collectCalls(node) {
        if (node.type === 'call_expression') {
          const callee = field(node, 'function');
          if (callee?.type === 'identifier') callSites.add(at(callee));
        }
        node.namedChildren.forEach(collectCalls);
      }
      if (allowRemoval) collectCalls(tree);
      const knownScalar = /^(?:int(?:8|16|32|64)_t|uint(?:8|16|32|64)_t|size_t|ptrdiff_t|byte|boolean)$/;
      const sdk = /#\s*include\s*[<"]esp_now\.h[>"]/.test([source, macroSource].join('\n'));
      function safelyCast(node, declarator, nativeParameter = false) {
        const type = field(node, 'type'), name = slice(type);
        const specifier = source.slice(at(node), at(nameOf(declarator)));
        if (/\bvolatile\b/.test(specifier) || identifiers(specifier).some(token => defined.has(token.text))) return false;
        if (type?.type === 'placeholder_type_specifier') return declarator.type === 'identifier';
        if (type?.type === 'primitive_type' || type?.type === 'sized_type_specifier') return true;
        return !aliasNames.has(name) && !macroNames.has(name) &&
          (knownScalar.test(name) || knownClasses.has(name) ||
            nativeParameter && parameterTypes?.has(name) || sdk && /^(?:esp_err_t|esp_now_send_status_t)$/.test(name));
      }

      function canDiscard(node, declarator, init) {
        if (!allowRemoval || macros.length || section || !/^(?:int|bool|float|double)$/.test(slice(field(node, 'type'))) ||
            node.namedChildren.some(child => ['type_qualifier', 'storage_class_specifier', 'attribute_specifier'].includes(child.type)) ||
            declarator.type !== 'identifier' || init.type !== 'call_expression') return false;
        const call = field(init, 'function'), args = field(init, 'arguments');
        if (call?.type !== 'identifier' || args?.namedChildCount !== 0) return false;
        const targets = functions.filter(fn => {
          const signature = field(fn, 'declarator');
          return field(signature, 'declarator')?.type === 'identifier' && slice(field(signature, 'declarator')) === slice(call) &&
            field(signature, 'parameters')?.namedChildCount === 0 && slice(field(fn, 'type')) === slice(field(node, 'type'));
        });
        const definition = targets.length === 1 && field(field(targets[0], 'declarator'), 'declarator');
        return definition && references.every(token => token.text !== slice(call) ||
          token.pos === at(definition) || callSites.has(token.pos)) &&
          Array.from(cppLexemes(source.slice(at(node), at(init)))).every(token => !token.kind);
      }

      function local(node) {
        if (!inSource(node) || node.parent.type !== 'compound_statement') return;
        const declarators = node.children.filter((_, i) => node.fieldNameForChild(i) === 'declarator');
        if (declarators.length !== 1) return;
        const binding = declarators[0], name = nameOf(binding);
        if (!name || /\b(?:maybe_unused|unused)\b/.test(slice(node).slice(0, at(name) - at(node)))) return;
        const word = slice(name), activeEnd = Math.min(source.length, end(node.parent));
        if (opaqueMacro || macroNames.has(word) || related.has(word) || uses(name, at(node), activeEnd)) return;
        const init = field(binding, 'value'), declarator = field(binding, 'declarator');
        let owner = node.parent;
        while (owner && !['function_definition', 'lambda_expression'].includes(owner.type)) owner = owner.parent;
        const header = owner ? text.slice(owner.startIndex, field(owner, 'body')?.startIndex) : '';
        let edits;
        if (init && !/\b(?:constexpr|consteval|naked)\b/.test(header) && safelyCast(node, declarator)) {
          if (canDiscard(node, declarator, init)) {
            const start = at(node), stop = at(init);
            edits = [{ start, end: stop, before: source.slice(start, stop), after: '' }];
          } else {
            const indent = lineIndent(source, at(node));
            edits = [insert(source, end(node), (indent === null ? ' ' : '\n' + indent) + '(void)' + word + ';')];
          }
        }
        add(variable, name, edits, optional.has(word), [at(node), end(node)]);
      }

      function params(node) {
        const body = field(node, 'body'), list = field(field(node, 'declarator'), 'parameters');
        if (!list || body?.type !== 'compound_statement' || !inSource(list) || at(body) < 0 || at(body) >= source.length) return;
        if (/\b(?:constexpr|consteval|naked)\b/.test(source.slice(at(node), at(body)))) return;
        const found = list.namedChildren.flatMap(entry => {
          const declarator = field(entry, 'declarator'), name = nameOf(declarator);
          if (!name || /\b(?:maybe_unused|unused)\b/.test(slice(entry))) return [];
          const word = slice(name);
          return opaqueMacro || macroNames.has(word) || related.has(word) ||
            uses(name, at(body), Math.min(source.length, end(body))) ? [] : [{ name, canCast: safelyCast(entry, declarator, true) }];
        });
        if (!found.length) return;
        const functionName = field(field(node, 'declarator'), 'declarator');
        const types = parseFunctionParams(slice(list).slice(1, -1)).map(item => item.type.replace(/\s+/g, ''));
        const mandatory = node.parent?.id === tree.id && functionName?.type === 'identifier' && slice(field(node, 'type')) === 'void' &&
          functions.filter(fn => field(field(fn, 'declarator'), 'declarator')?.text === functionName.text).length === 1 &&
          requiredCallbacks.some(callback => callback.name === functionName.text &&
            JSON.stringify(callback.types) === JSON.stringify(types));
        if (mandatory) {
          for (const { name } of found) lint.push({ code: parameter, offset: at(name), endOffset: end(name), severity: 'info',
            message: 'Параметр «' + slice(name) + '» не используется, но входит в обязательную сигнатуру зарегистрированного обработчика.',
            advice: 'Сохраните сигнатуру callback-функции.' });
          return;
        }
        const suppress = found.filter(item => item.canCast);
        const firstLine = body.namedChildren[0];
        const indent = (firstLine && inSource(firstLine) && lineIndent(source, at(firstLine))) ||
          leading(source, at(body)) + '    ';
        const offset = at(body) + 1;
        const tail = source.slice(offset);
        const newline = /^[ \t]*\r?\n/.test(tail) ? '' : '\n' + leading(source, at(body));
        const edits = [insert(source, offset, suppress.map(item => '\n' + indent + '(void)' + slice(item.name) + ';').join('') + newline)];
        for (const item of found) add(parameter, item.name, item.canCast ? edits : undefined, optional.has(slice(item.name)));
      }

      function checkIndent(node) {
        if (!inSource(node) || field(node, 'alternative') || node.parent.type !== 'compound_statement') return;
        const inside = field(node, 'consequence'), next = node.nextNamedSibling;
        if (inside?.type !== 'expression_statement' || next?.type !== 'expression_statement' || !inSource(next)) return;
        const indent = lineIndent(source, at(node)), childIndent = lineIndent(source, at(inside)), nextIndent = lineIndent(source, at(next));
        if (indent == null || childIndent == null || nextIndent !== childIndent || childIndent.length <= indent.length ||
            !childIndent.startsWith(indent) || (childIndent.includes('\t') && childIndent.includes(' ')) ||
            directives.some(directive => directive.position >= at(node) && directive.position < at(next))) return;
        const offset = at(next), token = cppTokens(source.slice(offset, end(next)))[0];
        lint.push({ code: indentation, severity: 'warning', offset, endOffset: offset + token.text.length,
          message: 'Отступ следующей инструкции выглядит как часть if, но она находится за пределами условия.',
          advice: 'Проверьте замысел и явно обозначьте границы фигурными скобками или исправьте отступ.' });
      }

      function walk(node) {
        if (node.type === 'declaration') local(node);
        if (node.type === 'function_definition' || node.type === 'lambda_expression') params(node);
        if (node.type === 'if_statement') checkIndent(node);
        node.namedChildren.forEach(walk);
      }
      walk(tree);
    }
    root.ino2ubiSyntax.withTree(text, inspectTree);
    return lint;
  }

  function canonical(parts) {
    if (!parts?.length) return;
    const links = parts.filter(part => typeof part === 'string');
    if (links.some(link => link !== links[0]) || links.length * 2 + 1 !== parts.length) return;
    const operands = parts.filter(part => typeof part !== 'string').map(part => part.parts ?
      !part.not && canonical(part.parts) : part.parameter && ['operand', part.parameter, part.operator, part.value, Boolean(part.not)]);
    if (operands.some(operand => !operand)) return;
    if (!links.length) return operands[0];
    return [links[0], ...operands.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))];
  }

  function nativeOptions(state, index, extra = '', conditionParts = item => state.conditions?.find(value => value.name === item.condition)?.parts) {
    const parts = state.codeParts || [], part = parts[index];
    const condition = item => canonical(conditionParts(item));
    const conditional = part.conditionType !== 'none';
    const base = conditional && part.conditionType === 'true' && condition(part);
    const optional = other => {
      if (!base || other.conditionType !== 'true') return false;
      const expression = condition(other), left = JSON.stringify(base);
      return expression?.[0] === 'and' && expression.length === 3 && expression.slice(1).some(clause =>
        JSON.stringify(clause) === left) && expression.slice(1).some(clause =>
        clause[0] === 'operand' && clause[2] === '==' && typeof clause[3] === 'boolean' && !clause[4] &&
        !left.includes(JSON.stringify(clause[1])));
    };
    const inSection = other => other.section === part.section && other.scope === part.scope;
    const neighbors = parts.filter((other, i) => i !== index && inSection(other));
    const body = ['setup', 'loop'].includes(part.section);
    let suffix = '', separated = new Set();
    if (part.section === 'function' && /\{\s*$/.test(part.source) && part.condition) {
      const end = parts.findIndex((other, i) => i > index && inSection(other) && other.position === part.position &&
        other.conditionType === part.conditionType && other.condition === part.condition);
      const middle = parts.slice(index + 1, end);
      if (end > index && /^\s*}\s*$/.test(parts[end].source) && middle.every(optional)) {
        suffix = '\n}';
        separated = new Set(middle);
      }
    }
    const pool = body ? neighbors.filter(other => other.position === part.position || !optional(other)) : [...separated];
    const isOptional = other => body ? optional(other) : separated.has(other);
    const sources = items => items.map(item => item.source).join('\n');
    return { section: part.section, suffix, relatedSource: sources(pool.filter(other => !isOptional(other))),
      optionalSource: sources(pool.filter(isOptional)), macroSource: [extra, sources(parts),
        ...Object.values(state.commonCode || {}).filter(value => typeof value === 'string')].join('\n') };
  }

  function permitsSuppression(before, after, options) {
    const candidates = [...new Map(inspect(before, options).flatMap(issue => (issue.edits || [])
      .filter(edit => edit.start === edit.end).map(edit => [edit.start, edit.after]))).entries()].sort((a, b) => a[0] - b[0]);
    let start = 0, output = 0, applied = false;
    for (const [offset, addition] of candidates) {
      const segment = before.slice(start, offset);
      if (!after.startsWith(segment, output)) return false;
      output += segment.length;
      if (after.startsWith(addition, output)) {
        output += addition.length;
        applied = true;
      }
      start = offset;
    }
    return applied && after.slice(output) === before.slice(start) &&
      root.ino2ubiSyntax.withTree(wrapped(after, options.section, options.suffix).text, () => true) === true;
  }

  root.ino2ubiCppWarnings = Object.freeze({ inspect, nativeOptions, permitsSuppression, wrapped,
    has: code => codes.has(code), fixable });
})(window);
