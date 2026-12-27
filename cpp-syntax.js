(function (root) {
  'use strict';

  const blank = text => text.replace(/[^\r\n]/g, ' ');
  const attributes = /\b(?:PROGMEM|IRAM_ATTR|ICACHE_RAM_ATTR|DRAM_ATTR|RTC_DATA_ATTR|RTC_NOINIT_ATTR|RTC_IRAM_ATTR|ARDUINO_ISR_ATTR)\b/g;
  const closing = new Map([['(', ')'], ['[', ']'], ['{', '}']]);
  const branchLimit = 12;
  const cache = new Map();
  let parser, ready, loadError;

  function wasm(key) {
    const data = root.ino2ubiSyntaxWasm?.[key];
    if (!data) throw new Error('Отсутствуют данные WASM: ' + key);
    return Uint8Array.from(atob(data), c => c.charCodeAt(0));
  }

  function initialize() {
    return ready ??= (async () => {
      if (typeof WebAssembly !== 'object') throw new Error('WebAssembly недоступен');
      if (typeof TreeSitter === 'undefined') throw new Error('Не загружен tree-sitter.js');
      const runtime = wasm('runtime'), cpp = wasm('cpp');
      await TreeSitter.init({ wasmBinary: runtime });
      const instance = new TreeSitter();
      instance.setLanguage(await TreeSitter.Language.load(cpp));
      parser = instance;
    })().catch(error => {
      console.error('INO2UBI: C++ initialization failed', error);
      loadError = 'Не удалось загрузить локальную проверку C++. Причина: ' +
        (error?.message || String(error)) + '. Откройте полную папку INO2UBI в браузере с WebAssembly.';
    });
  }

  const issue = (offset, message, advice, code = 'CPP-SYNTAX') => ({ offset, message, advice, code });
  const missingSemicolon = offset => issue(offset, 'Пропущена точка с запятой.',
    'Добавьте ; в конце объявления или оператора.', 'CPP-MISSING-SEMICOLON');

  function branchStructure(directives) {
    const stack = [];
    for (const directive of directives) {
      const { kind, position } = directive;
      if (/^if(?:def|ndef)?$/.test(kind)) stack.push({ directive, elseSeen: false });
      else if (/^(?:else|elif(?:def|ndef)?|endif)$/.test(kind)) {
        const top = stack.at(-1);
        if (!top || (top.elseSeen && kind !== 'endif'))
          return issue(position, `Директива #${kind} не соответствует условному блоку.`, 'Проверьте порядок #if, #elif, #else и #endif.');
        if (kind === 'endif') stack.pop();
        if (kind === 'else') top.elseSeen = true;
      }
    }
    if (stack.length)
      return issue(stack.at(-1).directive.position, 'Не закрыта условная директива препроцессора.', 'Добавьте соответствующую директиву #endif.');
    return null;
  }

  function project(source, directives, choices, keepDirectives = false) {
    const stack = [];
    const definitions = new Map();
    let active = true, cursor = 0, choice = 0, text = '';
    for (const { kind, position, end, raw } of directives) {
      const code = source.slice(cursor, position);
      const directive = source.slice(position, end);
      text += (active ? code : blank(code)) + (keepDirectives && (active || /^(?:el|endif)/.test(kind)) ? directive : blank(directive));
      cursor = end;
      if (choices !== null && active) {
        if (kind === 'define') {
          const macro = cppMacroDefinition(raw);
          if (macro) definitions.set(macro.name, { defined: true, value: macro.parameters ? '' : macro.value });
        } else if (kind === 'undef') {
          const name = /^#\s*undef\s+([A-Za-z_]\w*)$/.exec(raw)?.[1];
          if (name) definitions.set(name, { defined: false, value: '0' });
        }
      }
      if (/^if(?:def|ndef)?$/.test(kind)) stack.push({ parent: active, taken: false });
      const frame = stack.at(-1);
      if (kind === 'endif') {
        active = frame.parent;
        stack.pop();
      } else if (/^(?:if(?:def|ndef)?|elif(?:def|ndef)?|else)$/.test(kind)) {
        // Other expressions depend on the board, macros or headers. Try possible branches.
        const expression = raw.replace(/^#\s*\w+\s*/, '');
        const simple = /^(?:([01])|\(\s*([01])\s*\))$/.exec(expression);
        const query = /^(!\s*)?defined\s*(?:\(\s*([A-Za-z_]\w*)\s*\)|([A-Za-z_]\w*))$/.exec(expression);
        const known = definitions.get(query ? query[2] || query[3] : expression);
        let literal = simple?.[1] ?? simple?.[2];
        if (known && (query || /(?:def|ndef)$/.test(kind))) {
          literal = (known.defined !== Boolean(query?.[1] || kind.endsWith('ndef'))) ? '1' : '0';
        } else if (known && /^[01]$/.test(known.value)) literal = known.value;
        active = frame.parent && !frame.taken;
        if (active && kind !== 'else') {
          if (literal !== undefined) active = literal === '1';
          else {
            // With no selected profile keep every potentially active branch.
            if (choices === null) continue;
            if (choice === choices.length) return null;
            active = choices[choice++];
          }
        }
        frame.taken ||= active;
      }
    }
    return text + (active ? source.slice(cursor) : blank(source.slice(cursor)));
  }

  function lex(source, checkBrackets, directives = []) {
    const openings = [];
    const token = /\/\/(?:\\\r?\n|[^\r\n])*|\/\*|[A-Za-z_]\w*|\d[\w.']*|["'()[\]{}]/g;
    const masked = [];
    let hasRawLiteral = false;
    let cursor = 0, directiveIndex = 0, match;
    while ((match = token.exec(source))) {
      const [value] = match;
      const offset = match.index;
      let end = token.lastIndex;
      if (value.startsWith('//')) end = token.lastIndex;
      else if (value === '/*') {
        const stop = source.indexOf('*/', end);
        if (stop < 0) return issue(offset, 'Не закрыт комментарий /*.', 'Добавьте */ в конце комментария.');
        end = stop + 2;
      } else if (/^(?:u8|[uUL])?R$/.test(value) && source[end] === '"') {
        const raw = cppRawLiteralAt(source, offset);
        if (!raw) return issue(offset, 'Недопустимый разделитель сырого строкового литерала.', 'Используйте до 16 допустимых символов в разделителе.');
        if (!raw.closed) return issue(offset, 'Не закрыт сырой строковый литерал.', 'Завершите литерал последовательностью ' + raw.close + '.');
        end = raw.end;
        hasRawLiteral = true;
      } else if (value === '"' || value === "'") {
        const literal = (value === '"' ? /"(?:\\(?:\r?\n|[^\r\n])|[^"\\\r\n])*"/y :
          /'(?:\\(?:\r?\n|[^\r\n])|[^'\\\r\n])*'/y);
        literal.lastIndex = offset;
        if (!literal.exec(source)) return issue(offset, value === '"' ? 'Не закрыта строка.' : 'Не закрыт символьный литерал.',
          `Добавьте закрывающую кавычку ${value} или экранируйте кавычку внутри литерала.`);
        end = literal.lastIndex;
      } else {
        while (directives[directiveIndex]?.end <= offset) directiveIndex++;
        const check = checkBrackets && !(directives[directiveIndex]?.position <= offset);
        if (check && closing.has(value)) openings.push({ value, offset });
        if (check && /^[)\]}]$/.test(value)) {
          const last = openings.pop();
          if (!last) return issue(offset, `Лишняя закрывающая скобка ${value}.`, 'Удалите лишнюю скобку или добавьте соответствующую открывающую.');
          if (closing.get(last.value) !== value)
            return issue(last.offset, `Не закрыта скобка ${last.value}.`, `Добавьте ${closing.get(last.value)} перед ${value}.`);
        }
        continue;
      }
      masked.push(source.slice(cursor, offset), blank(source.slice(offset, end)));
      cursor = end;
      token.lastIndex = end;
    }
    if (openings.length) {
      const { value, offset } = openings.at(-1);
      return issue(offset, `Не закрыта скобка ${value}.`, `Добавьте соответствующую скобку ${closing.get(value)}.`);
    }
    masked.push(source.slice(cursor));
    return { masked: masked.join(''), hasRawLiteral };
  }

  function flowIssue(rootNode, prefixLength, bodySection) {
    const loops = new Set(['for_statement', 'for_range_loop', 'while_statement', 'do_statement']);
    const names = { return_statement: 'return', break_statement: 'break', continue_statement: 'continue' };
    const pending = [rootNode];
    while (pending.length) {
      const node = pending.pop();
      const keyword = names[node.type];
      for (let i = node.namedChildCount - 1; i >= 0; i--) pending.push(node.namedChild(i));
      if (!keyword) continue;
      let allowed = false, functionNode = null;
      for (let parent = node.parent; parent; parent = parent.parent) {
        if (parent.type === 'function_definition' || parent.type === 'lambda_expression') {
          functionNode = parent;
          break;
        }
        if (loops.has(parent.type) || (keyword === 'break' && parent.type === 'switch_statement')) allowed = true;
      }
      const offset = Math.max(0, node.startIndex - prefixLength);
      if (keyword === 'return') {
        if (!functionNode) return issue(offset, 'return допустим только внутри функции или лямбды.',
          'Перенесите оператор в тело функции.', 'CPP-RETURN-CONTEXT');
        if (functionNode.type === 'lambda_expression') continue;
        const declarator = functionNode.childForFieldName('declarator');
        const name = declarator?.childForFieldName('declarator')?.text;
        const section = name === 'ino2ubiSyntaxFragment' ? bodySection : name;
        if (!['setup', 'loop'].includes(section) || functionNode.parent?.type !== 'translation_unit') continue;
        if (name !== 'ino2ubiSyntaxFragment' && (functionNode.childForFieldName('type')?.text !== 'void' ||
            !/^\(\s*(?:void\s*)?\)$/.test(declarator.childForFieldName('parameters')?.text))) continue;
        return issue(offset, `return внутри ${section}(): он завершит общий ${section}() FLProg.`,
          'Замените ранний выход на if/else или вынесите код во вспомогательную функцию.', 'FLPROG-SHARED-RETURN');
      }
      if (!allowed) return issue(offset, keyword === 'break'
        ? 'break допустим только внутри цикла или switch.' : 'continue допустим только внутри цикла.',
      'Проверьте границы управляющего блока. Переход из вложенной функции или лямбды во внешний цикл невозможен.',
      `CPP-${keyword.toUpperCase()}-CONTEXT`);
    }
    return null;
  }

  function treeIssue(text, masked, body, bodySection, flow) {
    const prefix = body ? 'void ino2ubiSyntaxFragment() {\n' : '';
    const suffix = body ? '\n}' : '';
    const parse = code => parser.parse(prefix + code + suffix);
    let tree = parse(text);
    try {
      if (!tree.rootNode.hasError) return flow ? flowIssue(tree.rootNode, prefix.length, bodySection) : null;
      // The bundled C++ grammar can mistake a member comparison in a condition
      // for a template_method (e.g. settings.hour < 0). Retry only the erroneous
      // condition, with an equal-length relational operator in the syntax-only
      // projection. Never modify the source or a well-formed template call.
      const comparisonOffsets = new Set();
      const pending = [tree.rootNode];
      while (pending.length) {
        const node = pending.pop();
        if (node.type === 'template_method' && node.parent?.type === 'field_expression') {
          const field = node.parent;
          const args = node.childForFieldName('arguments');
          const opener = args?.firstChild;
          let condition = field.parent;
          while (condition && !['condition_clause', 'compound_statement', 'translation_unit'].includes(condition.type))
            condition = condition.parent;
          const argument = args?.namedChildren;
          const isExpression = argument?.length === 1 && /^(?:number_literal|identifier|field_expression|binary_expression|unary_expression|parenthesized_expression|subscript_expression|call_expression)$/.test(argument[0].type);
          const offset = opener?.startIndex - prefix.length;
          if (condition?.type === 'condition_clause' && condition.hasError &&
              field.parent?.type !== 'call_expression' && isExpression && opener?.type === '<' &&
              offset >= 0 && masked[offset] === '<') comparisonOffsets.add(offset);
        }
        // A misparsed template can be valid in isolation but leave an ERROR
        // sibling in its enclosing condition, so inspect that whole condition.
        if (node.hasError || node.type === 'condition_clause' ||
            node.parent?.type === 'condition_clause' || node.type === 'field_expression')
          pending.push(...node.namedChildren);
      }
      // With two member comparisons in one condition the grammar can lose
      // the entire if node. Recover only simple member comparisons whose
      // right operand ends at a logical operator or a closing parenthesis.
      const tokens = Array.from(cppLexemes(text)).filter(t => t.kind !== 'line' && t.kind !== 'block');
      const parens = [];
      for (let i = 0; i < tokens.length; i++) {
        const { text: token, pos } = tokens[i];
        if (token === '(') parens.push(['if', 'while'].includes(tokens[i - 1]?.text) || Boolean(parens.at(-1)));
        else if (token === ')') parens.pop();
        else if (token === '<' && parens.at(-1) && /^[A-Za-z_]\w*$/.test(tokens[i - 1]?.text || '') &&
                 ['.', '->'].includes(tokens[i - 2]?.text)) {
          let rhs = i + 1;
          if (['+', '-'].includes(tokens[rhs]?.text)) rhs++;
          if (/^(?:[A-Za-z_]\w*|\d[\w.']*)$/.test(tokens[rhs]?.text || '') &&
              [')', '&&', '||'].includes(tokens[rhs + 1]?.text)) comparisonOffsets.add(pos);
        }
      }
      if (comparisonOffsets.size) {
        const chars = text.split('');
        for (const offset of comparisonOffsets) chars[offset] = '>';
        const projected = chars.join('');
        let retry = parse(projected);
        try {
          // Confirm every substituted token really became a relational
          // binary expression, rather than another grammatical construct.
          const verified = new Set();
          const nodes = [retry.rootNode];
          while (nodes.length) {
            const node = nodes.pop();
            if (node.type === 'binary_expression') {
              const op = node.childForFieldName('operator');
              const offset = op?.startIndex - prefix.length;
              if (op?.type === '>' && comparisonOffsets.has(offset)) verified.add(offset);
            }
            nodes.push(...node.namedChildren);
          }
          if (verified.size === comparisonOffsets.size) {
            if (!retry.rootNode.hasError)
              return flow ? flowIssue(retry.rootNode, prefix.length, bodySection) : null;
            // Keep checking real syntax errors in the disambiguated tree.
            // The projection is length-preserving, so diagnostics still point
            // to the original source and the existing semicolon check works.
            tree.delete();
            tree = retry;
            retry = null;
            text = projected;
          }
        } finally { retry?.delete(); }
      }
      let node = tree.rootNode;
      while (node.type !== 'ERROR' && !node.isMissing) {
        const child = node.children.find(item => item.hasError || item.isMissing || item.type === 'ERROR');
        if (!child) break;
        node = child;
      }
      const offset = Math.min(text.length, Math.max(0, node.startIndex - prefix.length));
      const lineStart = offset ? text.lastIndexOf('\n', offset - 1) + 1 : 0;
      const lineEnd = text.indexOf('\n', offset);
      const line = masked.slice(lineStart, lineEnd < 0 ? undefined : lineEnd);
      // Some Arduino/library statement macros carry their own semicolon.
      if (/^\s*[A-Z][A-Z0-9_]*\s*\([^;]*\)\s*$/.test(line)) return null;
      if (node.isMissing && node.type === ';') {
        let previous = node.previousSibling;
        while (previous && (previous.isMissing || previous.type === 'comment')) previous = previous.previousSibling;
        const end = previous ? Math.max(0, previous.endIndex - prefix.length) : text.slice(0, offset).trimEnd().length;
        return missingSemicolon(Math.min(offset, end));
      }
      for (const end of [lineEnd < 0 ? text.length : lineEnd, lineStart - 1]) {
        if (end < 0) continue;
        const last = masked.slice(0, end).search(/\S\s*$/);
        if (last < 0 || /[;{}]/.test(masked[last])) continue;
        const insert = last + 1;
        const repaired = parse(text.slice(0, insert) + ';' + text.slice(insert));
        const valid = !repaired.rootNode.hasError;
        repaired.delete();
        if (valid) return missingSemicolon(insert);
      }
      return issue(offset, 'Синтаксическая ошибка C++.', 'Проверьте выражение или объявление на указанной строке и перед ней.');
    } finally {
      tree.delete();
    }
  }

  function projectRawStringRuns(source, masked) {
    const runs = [];
    let run;
    for (const {text,pos,kind} of cppLexemes(source)) {
      if (kind !== 'raw' && !(kind === 'literal' && /^(?:u8|[uUL])?"/.test(text))) {
        run = undefined;
        continue;
      }
      if (!run) runs.push(run = {start:pos, end:pos, raw:false});
      run.end = pos + text.length;
      run.raw ||= kind === 'raw';
    }
    for (const {start,end,raw} of runs) {
      if (!raw) continue;
      const replacement = blank(source.slice(start,end-2)) + '""';
      source = source.slice(0,start) + replacement + source.slice(end);
      masked = masked.slice(0,start) + replacement + masked.slice(end);
    }
    return {source,masked};
  }

  function inspect(source, body, template, bodySection, flow) {
    const placeholders = [];
    const templateCode = template ? maskCppRawLiterals(source) : source;
    const input = template ? source.replace(/@(?:value|input|output|parameter|index)@/g, (placeholder, start) => {
      if (templateCode[start] !== '@') return placeholder;
      placeholders.push([start, start + placeholder.length]);
      return 'x' + blank(placeholder.slice(1));
    }) : source;
    const directives = input.includes('#') ? cppDirectives(input) : [];
    const structure = branchStructure(directives);
    if (structure) {
      const lexical = lex(input, false);
      return lexical.offset !== undefined ? lexical : structure;
    }
    const choices = [[]], results = [];
    // User macros that supply unmatched delimiters are valid after expansion.
    const structuralMacros = directives.filter(d => d.kind === 'define').map(d => cppMacroDefinition(d.raw))
      .filter(macro => macro && /скобка/.test(lex(macro.value, true).message || ''));
    for (let i = 0; i < choices.length; i++) {
      const active = project(input, directives, choices[i], true);
      if (active === null) {
        if (choices.length >= branchLimit * 2 - 1) return null;
        choices.push([...choices[i], false], [...choices[i], true]);
        continue;
      }
      const macroUseSource = structuralMacros.length ? maskCppDirectives(maskNonCode(active), directives) : '';
      const hasStructuralMacro = structuralMacros.some(({ name }) => new RegExp(`\\b${name}\\b`).test(macroUseSource));
      const lexical = lex(active, !hasStructuralMacro, directives);
      let problem = lexical.offset !== undefined ? lexical : null;
      if (!problem && !hasStructuralMacro) {
        let projected = maskCppDirectives(maskComments(active), directives);
        let masked = maskCppDirectives(lexical.masked, directives);
        for (const { 0: word, index: offset } of masked.matchAll(attributes)) {
          projected = projected.slice(0, offset) + blank(word) + projected.slice(offset + word.length);
        }
        // Lexing verified the delimiters. Use a single empty string for each
        // adjacent string sequence containing a raw token, at its original end.
        if (lexical.hasRawLiteral) {
          const result = projectRawStringRuns(projected, masked);
          projected = result.source;
          masked = result.masked;
        }
        problem = treeIssue(projected, masked, body, bodySection, flow);
      }
      if (problem?.code === 'CPP-MISSING-SEMICOLON') {
        const placeholder = placeholders.find(([start, end]) => problem.offset > start && problem.offset < end);
        if (placeholder) problem.offset = placeholder[1];
      }
      if (!problem || (results.length && (results[0].offset !== problem.offset || results[0].message !== problem.message))) return null;
      results.push(problem);
    }
    return results[0] || null;
  }

  function check(source, { body = false, template = false, bodySection, flow = false } = {}) {
    if (!parser) throw new Error(loadError || 'Локальная проверка C++ ещё загружается.');
    const key = `${+body}${+template}${+flow}:${bodySection || ''}:${source}`;
    if (cache.has(key)) return cache.get(key);
    const problem = inspect(source, body, template, bodySection, flow);
    const offset = problem?.offset;
    const result = problem && { ...problem, line: source.slice(0, offset).split('\n').length,
      column: offset ? offset - source.lastIndexOf('\n', offset - 1) : 1 };
    if (cache.size >= 48) cache.delete(cache.keys().next().value);
    cache.set(key, result);
    return result;
  }

  function maskInactive(source) {
    if (!/#\s*if/.test(source)) return source;
    const directives = cppDirectives(source);
    return branchStructure(directives) ? source : project(source, directives, null, true);
  }

  function withTree(source, read, { allowErrors = false } = {}) {
    if (!parser) return;
    const directives = cppDirectives(source);
    let projected = maskCppDirectives(maskComments(source), directives);
    if (Array.from(cppLexemes(projected)).some(token => token.kind === 'raw'))
      projected = projectRawStringRuns(projected, maskNonCode(projected)).source;
    const tree = parser.parse(projected);
    try {
      if (allowErrors || !tree.rootNode.hasError) return read(tree.rootNode);
    } finally {
      tree.delete();
    }
  }

  root.ino2ubiSyntax = { initialize, check, maskInactive, withTree };
})(window);
