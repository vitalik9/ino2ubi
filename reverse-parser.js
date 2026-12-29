/* UBI/UBL reader. The source and SIXX graph are retained independently of the
 * typed view. Graph keys are document-local indices, including for anonymous objects. */
(function (root) {
  'use strict';

  const LEGACY_BLOCK = 'CodeUserBlock';
  const FBD_BLOCK = 'FBDUserBlock';
  const PROFESSIONAL_BLOCK = 'UserCodeMultiBlockBlockInstance';
  const LEGACY_GROUP = 'BlocksLibraryGroup';
  const LEGACY_ELEMENT = 'BlocksLibraryElement';
  const PROFESSIONAL_ELEMENT = 'UserCodeMultiBlockBlockLibraryElement';
  const PREFIX = 'UserCodeMultiBlock';
  const SECTIONS = ['declare', 'setup', 'loop', 'function'];
  const POSITIONS = new Map([
    ['startPart', 'start'], ['stopPart', 'stop'], ['inseptPart', 'insert'], ['codePart', 'neitral']
  ]);
  const DATA_TYPES = new Set([
    'BooleanDataType', 'ByteDataType', 'CharDataType', 'IntegerDataType', 'LongDataType',
    'UnsignedLongDataType', 'FloatDataType', 'StringDataType'
  ]);
  const PARAMETER_FORMS = new Map([
    [PREFIX + 'InputFieldParametrSpecies', 'input'],
    [PREFIX + 'ComboBoxParametrSpecies', 'select'],
    [PREFIX + 'RadioButtonParametrSpecies', 'radio'],
    [PREFIX + 'CheckBoxParametrSpecies', 'checkbox']
  ]);
  const COMPARATORS = new Map([
    ['Equal', '=='], ['NotEqual', '!='], ['More', '>'], ['MoreOrEqual', '>='], ['LessOrEqual', '<=']
  ].map(([name, sign]) => [PREFIX + 'SubCondition' + name + 'Operator class', sign]));
  const TAGS = new Map([
    ['UseInCodeInputOutputTag', ['contact', PREFIX + 'InputOutput']],
    ['UseInCodeStandartParametrTag', ['parameter', PREFIX + 'StandartParametr']],
    ['UseInCodePhysicalPinParametrTag', ['physical-pin', PREFIX + 'PhysicalPinParametr']],
    ['UseInCodeArrayParametrTag', ['special-array', PREFIX + 'ArrayParametr']],
    ['UseInCodeUUIDTag', ['instance-uuid', PROFESSIONAL_BLOCK]],
    ['UseInCodeMultiBlockUUIDTag', ['multiblock-uuid', null]]
  ].map(([type, spec]) => [PREFIX + type, spec]));

  function decode(bytes, source) {
    const has = (...head) => head.every((value, i) => bytes[i] === value);
    if (has(0xff, 0xfe, 0, 0) || has(0, 0, 0xfe, 0xff) ||
        has(0, 0, 0, 0x3c) || has(0x3c, 0, 0, 0)) {
      throw new Error('Кодировка UTF-32 не поддерживается.');
    }
    let detected, bom = 0;
    if (has(0xef, 0xbb, 0xbf)) { detected = 'utf-8'; bom = 3; }
    else if (has(0xff, 0xfe)) { detected = 'utf-16le'; bom = 2; }
    else if (has(0xfe, 0xff)) { detected = 'utf-16be'; bom = 2; }
    else if (bytes[0] && bytes[1] === 0) detected = 'utf-16le';
    else if (bytes[0] === 0 && bytes[1]) detected = 'utf-16be';

    const declaration = text => /^<\?xml\s[^?]*?\bencoding\s*=\s*(['"])([\w.-]+)\1/i.exec(text)?.[2].toLowerCase();
    const asciiHead = detected ? '' : new TextDecoder('iso-8859-1').decode(bytes.subarray(0, 1024));
    const declared = declaration(asciiHead);
    if (!detected && declared?.startsWith('utf-16')) {
      throw new Error('Байты XML не соответствуют объявленной кодировке UTF-16.');
    }
    source.encoding = detected || declared || 'utf-8';
    if (!['utf-8', 'utf-16le', 'utf-16be', 'windows-1251'].includes(source.encoding)) {
      throw new Error('Неподдерживаемая кодировка XML: ' + source.encoding);
    }
    source.bom = bom;
    try {
      source.xml = new TextDecoder(source.encoding, { fatal: true, ignoreBOM: true }).decode(bytes.subarray(bom));
    } catch (error) {
      // Legacy SIXX files may omit both BOM and the XML declaration.
      // Never reinterpret explicitly marked files or non-SIXX input.
      if (detected || declared || !/^(?:\s|<\?xml[^?]*\?>)*<sixx\.object(?:\s|>)/.test(asciiHead)) throw error;
      const legacy = new TextDecoder('windows-1251', { fatal: true }).decode(bytes);
      if (!/[\u0400-\u04ff]/.test(legacy) || legacy.includes('\ufffd') || bytes.includes(0x98)) throw error;
      source.encoding = 'windows-1251';
      source.xml = legacy;
    }
    const actual = declaration(source.xml);
    if (actual && actual !== source.encoding && !(actual === 'utf-16' && source.encoding.startsWith('utf-16'))) {
      throw new Error('Кодировка XML в декларации расходится с байтами файла: ' + actual);
    }
  }

  function buildGraph(doc, report) {
    const elements = Array.from(doc.getElementsByTagName('sixx.object'));
    const keys = new Map(elements.map((element, key) => [element, key]));
    const attr = (element, name) => element.getAttribute('sixx.' + name) ?? undefined;
    const nodes = elements.map((element, key) => ({
      key, parent: keys.get(element.parentElement),
      id: attr(element, 'id'), ref: attr(element, 'idref'),
      name: attr(element, 'name'), type: attr(element, 'type'), env: attr(element, 'env'),
      children: Array.from(element.children, child => keys.get(child)).filter(key => key !== undefined),
      text: Array.from(element.childNodes).filter(child => child.nodeType === 3 || child.nodeType === 4)
        .map(child => child.nodeValue).join(''),
      target: undefined
    }));
    const byId = new Map();
    const ambiguousIds = new Set();
    for (const node of nodes) {
      if (node.id === undefined) continue;
      if (!node.id.trim()) report('error', 'INVALID_ID', 'Пустой sixx.id.', node);
      else if (byId.has(node.id)) {
        ambiguousIds.add(node.id);
        report('error', 'DUPLICATE_ID', 'Повторный sixx.id: ' + node.id, node);
      } else byId.set(node.id, node.key);
    }
    for (const id of ambiguousIds) byId.delete(id);
    for (const node of nodes) {
      if (node.ref === undefined) continue;
      if (node.id !== undefined || node.type !== undefined || node.children.length || node.text.trim()) {
        report('error', 'INVALID_REFERENCE', 'Ссылка одновременно содержит определение или значение.', node);
        continue;
      }
      node.target = byId.get(node.ref);
      if (node.target === undefined) {
        const ambiguous = ambiguousIds.has(node.ref);
        report('error', ambiguous ? 'AMBIGUOUS_REFERENCE' : 'MISSING_REFERENCE',
          (ambiguous ? 'Неоднозначная ссылка sixx.idref: ' : 'Отсутствует объект sixx.idref: ') + node.ref, node);
      }
    }
    for (const element of doc.getElementsByTagName('*')) {
      if (element.tagName !== 'sixx.object') {
        report('warning', 'UNSUPPORTED_XML_ELEMENT', 'Неизвестный элемент XML: ' + element.tagName,
          nodes[keys.get(element.parentElement)]);
      }
    }
    return { nodes, byId, root: keys.get(doc.documentElement) };
  }

  // Lexical evidence only. Keep strings and comments as units so their contents
  // cannot produce include directives or cross-block calls.
  function cppLexemes(text) {
    return [...text.matchAll(/(?:u8|[uUL])?R"([^\s()\\]{0,16})\([\s\S]*?\)\1"|\/\/(?:\\\r?\n|[^\r\n])*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'|[A-Za-z_]\w*|\d[\w.']*|::|->|\S/g)];
  }

  function includeDirectives(text) {
    const includes = [];
    const masked = text.split('');
    for (const token of cppLexemes(text)) {
      const value = token[0];
      if (/^\/[/*]|^(?:u8|[uUL])?R"/.test(value) || /[\r\n]/.test(value)) {
        for (let i = token.index; i < token.index + value.length; i++) {
          if (!/[\r\n]/.test(text[i])) masked[i] = ' ';
        }
      }
    }
    const clean = masked.join('');
    for (const match of clean.matchAll(/^[ \t]*#[ \t]*include\b([^\r\n]*)/gm)) {
      if (match[0].includes('\0')) continue;
      const arg = match[1].trim();
      const header = /^(?:<([^>]+)>|"([^"]+)")\s*$/.exec(arg);
      includes.push({ directive: text.slice(match.index, match.index + match[0].length),
        header: header?.[1] ?? header?.[2], style: header?.[1] ? 'angle' : header ? 'quote' : undefined });
    }
    return includes;
  }

  function extract(result, report) {
    const { nodes, root: rootKey } = result.graph;
    const resolve = node => node?.ref === undefined ? node : nodes[node.target];
    const children = node => (node?.children ?? []).map(key => nodes[key]);
    const nativePath = node => {
      const path = [];
      for (let entry = node; entry; entry = nodes[entry.parent]) path.unshift(entry.name ?? entry.type ?? entry.ref);
      return path.join('/');
    };
    const unexpected = (node, expected) => report('error', 'UNEXPECTED_TYPE',
      'Ожидался тип ' + expected + ', получен ' + (node.type ?? 'без типа') + '.', node);
    function as(node, type) {
      const value = resolve(node);
      if (!value || value.type === type) return value;
      unexpected(value, type);
    }
    function field(node, name, required = false) {
      const fields = children(node).filter(child => child.name === name);
      if (fields.length === 1) return resolve(fields[0]);
      if (fields.length > 1) report('error', 'DUPLICATE_FIELD', 'Поле встречается несколько раз: ' + name, node);
      else if (required && node) report('error', 'MISSING_FIELD', 'Нет поля ' + name + '.', node);
    }
    function list(node) {
      return children(as(node, 'OrderedCollection')).map(resolve).filter(Boolean);
    }
    function value(node) {
      if (!node) return undefined;
      if (node.type === 'True' || node.type === 'False') return node.type === 'True';
      return node.children.length ? undefined : node.text;
    }
    const values = (node, names) => Object.fromEntries(names.map(name => [name, value(field(node, name))]));
    const bool = (node, name) => {
      const entry = field(node, name);
      if (!entry || entry.type === 'True' || entry.type === 'False') return value(entry);
      unexpected(entry, 'True/False');
    };
    const location = node => node && ({ key: node.key, sixxId: node.id, type: node.type });
    function identify(node) {
      const id = field(node, 'id');
      return { ...location(node), ...(id && { logicalId: { ...location(id), value: value(id) } }) };
    }
    const unsupported = (node, what) => report('warning', 'UNSUPPORTED_CONSTRUCT',
      'Неподдерживаемая конструкция (' + what + '): ' + (node.type ?? 'без типа'), node);
    function text(node) {
      if (!node) return undefined;
      if (node.type === 'String') return { ...location(node), text: node.text };
      if (node.type === 'Text') {
        const string = as(field(node, 'string', true), 'String');
        return { ...location(node), text: string?.text, runs: location(field(node, 'runs')) };
      }
      unexpected(node, 'String/Text');
    }
    function within(node, parents, action) {
      if (parents.includes(node.key) || parents.length >= 128) {
        report('error', parents.includes(node.key) ? 'COMPOSITION_CYCLE' : 'NESTING_LIMIT',
          'Цикл или чрезмерная вложенность дерева состава.', node);
        return { ...location(node), incomplete: true };
      }
      return action([...parents, node.key]);
    }
    function dataType(node, name = 'type', required = true) {
      const entry = field(node, name, required);
      if (entry && !DATA_TYPES.has(entry.type?.replace(/ class$/, ''))) unsupported(entry, 'тип данных');
      return location(entry);
    }

    const virtual = new Map();
    function virtualEntry(node, parents = []) {
      if (virtual.has(node.key)) return virtual.get(node.key);
      return within(node, parents, trail => {
        const entry = { ...location(node), ...values(node, ['name', 'extension']) };
        if (node.type === 'VirtualDirectory') {
          entry.entries = list(field(node, 'contents', true)).map(child => virtualEntry(child, trail));
        } else if (node.type === 'VirtualFile') {
          const data = as(field(node, 'contents', true), 'ByteArray');
          entry.contents = location(data);
          if (data) {
            if (!/^(?:[\da-f]{2})*$/i.test(data.text)) {
              report('error', 'INVALID_BYTE_ARRAY', 'ByteArray должен содержать пары шестнадцатеричных цифр.', data);
            } else {
              entry.bytes = new Uint8Array(data.text.length / 2);
              for (let i = 0; i < entry.bytes.length; i++) {
                entry.bytes[i] = Number.parseInt(data.text.slice(2 * i, 2 * i + 2), 16);
              }
            }
          }
        } else unsupported(node, 'элемент виртуальной библиотеки');
        virtual.set(node.key, entry);
        return entry;
      });
    }
    function readLibrary(node) {
      if (node.type !== 'CodeUserBlockLibrary') {
        unsupported(node, 'встроенная библиотека');
        return location(node);
      }
      const directory = as(field(node, 'directory', true), 'VirtualDirectory');
      return { ...location(node), directory: directory && virtualEntry(directory) };
    }

    function legacyDeclaration(node) {
      const parts = values(node, ['firstPart', 'name', 'lastPart', 'define']);
      let restored;
      if (node.type === LEGACY_BLOCK + 'DeclareEmptyBlock') restored = '';
      else if (node.type === LEGACY_BLOCK + 'DeclareSingleLineCommentBlock') {
        const comment = as(field(node, 'text', true), 'String')?.text;
        if (comment !== undefined && !/[\r\n]/.test(comment)) restored = '//' + comment;
        else if (comment !== undefined) unsupported(node, 'многострочное содержимое однострочного комментария');
      }
      else if (node.type === LEGACY_BLOCK + 'DeclareStandartBlock') {
        if (Object.values(parts).slice(0, 3).every(part => typeof part === 'string')) {
          const { firstPart, name, lastPart } = parts;
          restored = firstPart + (firstPart && name && !/\s$/.test(firstPart) && !/^\s/.test(name) ? ' ' : '') +
            name + (lastPart.startsWith('=') ? ' ' : '') + lastPart;
        } else report('warning', 'INCOMPLETE_DECLARATION', 'Отсутствует часть объявления C++.', node);
      } else if (node.type === LEGACY_BLOCK + 'DeclareDefineBlock') {
        if (typeof parts.define === 'string' && typeof parts.name === 'string') {
          restored = [parts.define, parts.name, parts.lastPart].filter(part => part !== undefined).join(' ');
        } else report('warning', 'INCOMPLETE_DECLARATION', 'Отсутствует часть директивы C++.', node);
      } else unsupported(node, 'объявление C++');
      return { ...location(node), ...parts, text: restored };
    }
    function legacyFunction(node) {
      if (node.type !== LEGACY_BLOCK + 'Function') {
        unsupported(node, 'функция C++');
        return location(node);
      }
      const signature = as(field(node, 'parsesFunctionName', true), LEGACY_BLOCK + 'FunctionName');
      const argumentsList = list(field(signature, 'parametrs', true)).map(argument => ({
        ...location(argument), ...values(as(argument, LEGACY_BLOCK + 'FunctionParametr'), ['declare', 'name'])
      }));
      const { declare, name } = values(signature, ['declare', 'name']);
      const args = argumentsList.map(arg => arg.declare === undefined ? undefined :
        [arg.declare, arg.name].filter(part => part !== undefined && part !== '').join(' '));
      const prototype = typeof declare === 'string' && typeof name === 'string' && args.every(arg => arg !== undefined)
        ? [declare, name].filter(Boolean).join(' ') + '(' + args.join(', ') + ')' : undefined;
      const body = text(field(node, 'functionBody', true));
      return { ...location(node), name, signature: location(signature), declare, arguments: argumentsList,
        prototype, body, text: prototype !== undefined && body?.text !== undefined ?
          prototype + ' {\n' + body.text + '\n}' : undefined };
    }
    function legacyItem(adaptor, role) {
      if (adaptor.type !== 'InputsOutputsAdaptorForUserBlock') {
        unsupported(adaptor, 'адаптер ' + role);
        return location(adaptor);
      }
      const parameter = role === 'parameter';
      const object = as(field(adaptor, 'object', true), parameter ? 'UserBlockParametr' : 'UniversalBlockInputOutput');
      const adapter = { ...identify(adaptor), comment: text(field(adaptor, 'comment')) };
      if (!object) return { adapter };
      const base = { ...identify(object), adapter, role, ...values(object, ['name']),
        dataType: dataType(object), owner: location(as(field(object, 'block'), LEGACY_BLOCK)) };
      if (!parameter) return { ...base, isInput: bool(object, 'isInput'), isNot: bool(object, 'isNot') };
      const defaults = values(object, ['numberDefaultValue', 'booleanDefaultValue', 'stringDefaultValue']);
      const declaredType = base.dataType?.type;
      const defaultValue = declaredType === 'BooleanDataType' ? defaults.booleanDefaultValue :
        declaredType === 'StringDataType' ? defaults.stringDefaultValue :
        DATA_TYPES.has(declaredType) ? defaults.numberDefaultValue : undefined;
      const hasDefaultValue = bool(object, 'hasDefaultValue');
      return { ...base, comment: text(field(object, 'comment')), hasDefaultValue, defaults,
        defaultValue: hasDefaultValue === true ? defaultValue : undefined,
        currentValue: value(field(object, 'currentValue')), pasteWithoutBrackets: bool(object, 'pasteWithoutBrackets'),
        bounds: { hasUpper: bool(object, 'hasUpRange'), upper: value(field(object, 'upRangeValue')),
          hasLower: bool(object, 'hasDownRange'), lower: value(field(object, 'downRangeValue')) } };
    }
    function legacyBlock(node) {
      const code = (part, type) => field(as(field(node, part + 'CodePart', true), LEGACY_BLOCK + type + 'CodePart'), 'code', true);
      const declarations = list(code('declare', 'Declare')).map(legacyDeclaration);
      const functions = list(code('function', 'Functuin')).map(legacyFunction);
      const setup = text(code('setup', 'Setup')), loop = text(code('loop', 'Loop'));
      const notCanManyUse = bool(node, 'notCanManyUse');
      const libraries = list(field(node, 'userLibraries')).map(readLibrary);
      const members = {};
      for (const name of ['blocks', 'variables']) {
        members[name] = list(field(node, name)).map(entry => {
          unsupported(entry, 'элемент старой коллекции ' + name);
          return location(entry);
        });
      }
      return {
        ...identify(node), kind: 'block', format: 'legacy', ...values(node, ['name', 'label']), description: text(field(node, 'info')),
        settings: { hasEnableInput: bool(node, 'hasEnableInput'), notCanManyUse,
          allowMultipleInstances: notCanManyUse === undefined ? undefined : !notCanManyUse },
        code: { declarations, functions, setup, loop }, libraries, members,
        includes: [...declarations, setup, loop, ...functions.map(fn => fn.body)]
          .flatMap(part => part?.text === undefined ? [] : includeDirectives(part.text)),
        inputs: list(field(node, 'inputs')).map(entry => legacyItem(entry, 'input')),
        outputs: list(field(node, 'outputs')).map(entry => legacyItem(entry, 'output')),
        parameters: list(field(node, 'parametrs')).map(entry => legacyItem(entry, 'parameter'))
      };
    }

    function tag(node) {
      if (!node) return undefined;
      if (node.type === PREFIX + 'UseInCodeTemporaryVariablesTag') {
        const type = dataType(node), identity = identify(node);
        const fields = children(node).map(child=>child.name);
        if (fields.length===2 && fields.includes('id') && fields.includes('type') &&
            identity.logicalId?.type==='SmallInteger' && /^[1-9]\d*$/.test(identity.logicalId.value) &&
            DATA_TYPES.has(type?.type?.replace(/ class$/, ''))) {
          report('warning','NATIVE_TEMPORARY_READ_ONLY','Временная переменная создаётся генератором FLProg.',node);
          return {...identity,kind:'temporary',dataType:type};
        }
        unsupported(node,'temporary variable tag');
        return {...identity,kind:'unknown'};
      }
      const spec = TAGS.get(node.type);
      if (!spec) {
        unsupported(node, 'тег подстановки');
        return { ...identify(node), kind: 'unknown', target: location(field(node, 'object')) };
      }
      const [kind, targetType] = spec;
      // Projection is read-only until the native parameter editor is implemented.
      if (kind === 'physical-pin') unsupported(node, 'тег подстановки');
      const target = targetType ? as(field(node, 'object', true), targetType) : undefined;
      if (kind === 'special-array') {
        const selector = as(field(node, 'type', true), 'Symbol');
        if (selector && (selector.children.length || !selector.text.trim()))
          report('error', 'INVALID_ARRAY_SELECTOR', 'Некорректный вид подстановки специального массива.', selector);
        report('warning', 'NATIVE_ARRAY_READ_ONLY', 'Тег специального массива доступен только для просмотра.', node);
        return { ...identify(node), kind, target: target && identify(target),
          targetName: value(field(target, 'name')), selector: value(selector), selectorNode: location(selector) };
      }
      return { ...identify(node), kind, target: target && identify(target),
        ...(kind === 'physical-pin' && { characteristic:location(field(node,'type')) }),
        targetName: kind === 'contact' || kind === 'parameter' || kind === 'physical-pin' ? value(field(target, 'name')) : undefined };
    }
    function codeTokens(code) {
      return children(as(code, 'OrderedCollection')).map(entry => {
        const item = resolve(entry);
        if (!item) return { ...location(entry), kind: 'unresolved', reference: entry.ref };
        if (item.type !== PREFIX + 'EditorCodeObject') {
          unsupported(item, 'объект редактора кода');
          return { ...location(item), kind: 'unknown' };
        }
        const tokenType = value(field(item, 'type', true));
        const content = field(item, 'value', true);
        const flags = { isComment: bool(item, 'isComment'), isTextConstant: bool(item, 'isTextConstant') };
        if (tokenType === 'plainText') {
          return { ...location(item), kind: 'text', text: as(content, 'String')?.text, ...flags };
        }
        if (tokenType === 'codeTag') return { ...location(item), kind: 'tag', tag: tag(content), ...flags };
        unsupported(item, 'вид объекта редактора: ' + tokenType);
        return { ...location(item), kind: 'unknown', value: location(content), ...flags };
      });
    }
    function visibility(node) {
      const conditionType = value(field(node, 'conditionType'));
      const conditional = conditionType === 'true' || conditionType === 'false';
      if (conditionType !== undefined && conditionType !== 'none' && !conditional) {
        unsupported(node, 'режим видимости: ' + conditionType);
      }
      return { conditionType, conditionIsAvalible: bool(node, 'conditionIsAvalible'),
        condition: location(as(field(node, 'condition', conditional), PREFIX + 'Condition')) };
    }
    function items(node, name) {
      return list(field(field(node, name), 'items', true));
    }
    function professionalCode(node, fieldName, scope, seen = new Map()) {
      const data = field(node, fieldName);
      const fragments = [];
      for (const section of SECTIONS) {
        const sectionNode = field(data, section + 'Section', true);
        for (const holder of children(sectionNode)) {
          if (!POSITIONS.has(holder.name)) {
            if (field(resolve(holder), 'items')) unsupported(holder, 'позиция фрагмента');
            continue;
          }
          for (const part of list(field(resolve(holder), 'items', true))) {
            if (part.type !== PREFIX + 'CodePartsInstance') {
              unsupported(part, 'фрагмент кода');
              continue;
            }
            const hostPosition = POSITIONS.get(holder.name);
            const previous = seen.get(part.key);
            if (previous) {
              (previous.additionalPlacements ??= []).push({ scope, hostSection: section, hostPosition, holder: holder.key });
              continue;
            }
            const code = field(part, 'codeText', true);
            // Older Professional files serialize an empty editor as Text with a RunArray.
            const emptyText = code?.type === 'Text' && text(code)?.text === '' &&
              Boolean(as(field(code, 'runs', true), 'RunArray'));
            const tokens = emptyText ? [] : codeTokens(code);
            const metadata = values(part, ['codeName', 'section', 'position']);
            // FLProg stores function fragments in codePart even when their native
            // position requests start/stop ordering. Retain both values; do not
            // normalize the serialized position or relax other section checks.
            const nativeFunctionPosition = section === 'function' && holder.name === 'codePart' &&
              ['start', 'stop'].includes(metadata.position);
            if (section !== metadata.section || (hostPosition !== metadata.position && !nativeFunctionPosition)) {
              report('warning', 'FRAGMENT_LAYOUT_MISMATCH', 'Поля секции и позиции расходятся с размещением фрагмента.', part);
            }
            const fragment = { ...identify(part), scope, hostSection: section, hostPosition, ...metadata, ...visibility(part),
              isCommon: bool(part, 'isCommon'), isMain: bool(part, 'isMain'), isNotViewInclude: bool(part, 'isNotViewInclude'),
              tokens, text: (code?.type === 'OrderedCollection' || emptyText) &&
                tokens.every(token => token.kind === 'text' && token.text !== undefined) ?
                tokens.map(token => token.text).join('') : undefined };
            seen.set(part.key, fragment);
            fragments.push(fragment);
          }
        }
      }
      return fragments;
    }
    function contact(node, role) {
      if (node.type !== PREFIX + 'InputOutput') {
        unsupported(node, 'контакт Professional');
        return location(node);
      }
      const code = field(node, 'code');
      return { ...identify(node), role, ...values(node, ['name', 'label']), dataType: dataType(node), ...visibility(node),
        isInput: bool(node, 'isInput'), hasVariable: bool(node, 'hasVariable'),
        tags: list(field(node, 'useInCodeTags')).map(tag),
        code: code && codeTokens(code) };
    }
    function parameter(node, scope, parents = []) {
      if (node.type === PREFIX + 'LibraryesFolder') {
        return within(node, parents, trail => ({ ...identify(node), kind: 'folder', ...values(node, ['name']), scope,
          items: list(field(node, 'items', true)).map(entry => parameter(entry, scope, trail)) }));
      }
      if (node.type === PREFIX + 'PhysicalPinParametr') {
        // Retain the native-export protection, even though the metadata is readable.
        unsupported(node, 'параметр Professional');
        return { ...identify(node), kind: 'physical-pin', scope, ...values(node, ['name']),
          description: text(field(node, 'description')), ...visibility(node),
          filters: list(field(node, 'usedFilters', true)).map(location), readOnly: true };
      }
      if (node.type === PREFIX + 'ArrayParametr') {
        const name = as(field(node, 'name', true), 'String');
        const filters = list(field(node, 'usedFilters', true));
        const binding = visibility(node);
        report('warning', 'NATIVE_ARRAY_READ_ONLY', 'Специальный массив доступен только для просмотра.', node);
        // The filters describe the allowed binding. A tag for the size does
        // not contain the size or the elements of the bound project array.
        return { ...identify(node), kind: 'special-array', scope, name: name?.text,
          description: text(field(node, 'description')), ...binding,
          conditionName: value(field(nodes[binding.condition?.key], 'name')),
          filters: filters.map(filter => ({ ...location(filter), ...(filter.env === 'Core' && { value: value(filter) }) })),
          elementTypes: filters
            .filter(filter => DATA_TYPES.has(filter.type?.replace(/ class$/, '')))
            .map(filter => filter.type.replace(/ class$/, '')),
          nativeProperties: children(node).filter(child =>
            !['id', 'name', 'description', 'conditionType', 'conditionIsAvalible', 'condition', 'usedFilters'].includes(child.name))
            .map(slot => ({ name: slot.name, ...location(slot), target: location(resolve(slot)), value: value(resolve(slot)) })),
          readOnly: true };
      }
      if (node.type !== PREFIX + 'StandartParametr') {
        unsupported(node, 'параметр Professional');
        return location(node);
      }
      const form = field(node, 'parametrSpecies', true);
      const kind = PARAMETER_FORMS.get(form?.type);
      if (form && !kind) unsupported(form, 'форма параметра');
      function choices(fieldName) {
        return list(field(form, fieldName)).map(choice => {
          if (choice.type !== PREFIX + 'ComboBoxParametrSpeciesChoice') unsupported(choice, 'вариант параметра');
          return { ...identify(choice), ...values(choice, ['text', 'value']), isDefault: bool(choice, 'isDefault') };
        });
      }
      return { ...identify(node), kind: 'parameter', scope, ...values(node, ['name']), dataType: dataType(node),
        description: text(field(node, 'description')), ...visibility(node), isInsertWithoutBrackets: bool(node, 'isInsertWithoutBrackets'),
        form: form && { ...identify(form), kind, ...values(form, ['defaultValue', 'minimumValue', 'maximumValue', 'text']),
          isEnabledByDefault: bool(form, 'isEnabledByDefault'), choices: choices('choices'), booleanChoices: choices('booleanChoices') } };
    }
    function conditionPart(node, parents) {
      if (node.type === PREFIX + 'ConditionOperator') {
        const operator = value(field(node, 'operator'));
        if (operator !== undefined && operator !== 'and' && operator !== 'or') unsupported(node, 'логическая связка');
        return { ...identify(node), kind: 'link', operator };
      }
      if (node.type === PREFIX + 'ConditionGroup') {
        return within(node, parents, trail => ({ ...identify(node), ...values(node, ['name']), kind: 'group',
          isNot: bool(node, 'isNot'), parts: conditionParts(node, trail) }));
      }
      if (node.type === PREFIX + 'SubCondition') {
        const rawOperand = field(node, 'operand', true), operator = field(node, 'operator', true);
        const rawValue = field(node, 'value');
        const cpu = rawOperand?.type === PREFIX + 'CPUParametr class';
        const controller = cpu && rawValue?.env === 'Arduino' && rawValue.children.length === 0 &&
          /^[A-Za-z][A-Za-z0-9]*ControllerDescriptorCPU class$/.test(rawValue.type || '');
        const operand = cpu ? { ...location(rawOperand), kind: 'controller', readOnly: true,
          path: nativePath(rawOperand), descriptor: location(rawValue) } : tag(rawOperand);
        if (operator && !COMPARATORS.has(operator.type)) unsupported(operator, 'сравнение');
        return { ...identify(node), kind: 'comparison', value: value(rawValue), valueType: dataType(node, 'valueType', !controller),
          isNot: bool(node, 'isNot'), tagIsAvalible: bool(node, 'tagIsAvalible'), operand,
          operator: location(operator), comparison: COMPARATORS.get(operator?.type) };
      }
      unsupported(node, 'элемент условия');
      return location(node);
    }
    function conditionParts(node, parents) {
      return list(field(node, 'conditionParts', true)).map(part => conditionPart(part, parents));
    }
    function conditions(node, library, scope) {
      function visit(condition, parents, folders) {
        if (condition.type === PREFIX + 'LibraryesFolder') {
          const folder = { ...location(condition), kind: 'folder', name: value(field(condition, 'name')),
            path: nativePath(condition), folders };
          result.conditionFolders.push(folder);
          return within(condition, parents, trail => list(field(condition, 'items', true))
            .flatMap(entry => visit(entry, trail, [...folders, folder.key])));
        }
        if (condition.type !== PREFIX + 'Condition') {
          unsupported(condition, 'условие');
          return location(condition);
        }
        return { ...identify(condition), ...values(condition, ['name']), scope, folders,
          parts: conditionParts(condition, [...parents, condition.key]) };
      }
      return items(node, library).flatMap(entry => visit(entry, [], []));
    }
    function includesInFragments(fragments) {
      // A tag is kept as a boundary so an include with a substituted operand
      // cannot be mistaken for a literal header.
      return fragments.flatMap(fragment => includeDirectives(fragment.tokens.map(token =>
        token.kind === 'text' && token.text !== undefined ? token.text : '\0').join(''))
        .map(include => ({ ...include, fragment: fragment.key })));
    }
    function professionalBlock(node) {
      const seen = new Map();
      const fragments = [...professionalCode(node, 'commonCodeData', 'block-common', seen),
        ...professionalCode(node, 'codeData', 'instance', seen)];
      const isUseItOnce = bool(node, 'isUseItOnce');
      return { ...identify(node), kind: 'block', format: 'professional', ...values(node, ['name', 'label']),
        description: text(field(node, 'info')), settings: { isUseItOnce, isReadOnly: bool(node, 'isReadOnly'),
          allowMultipleInstances: isUseItOnce === undefined ? undefined : !isUseItOnce },
        code: { fragments }, includes: includesInFragments(fragments),
        inputs: items(node, 'inputsLibrary').map(entry => contact(entry, 'input')),
        outputs: items(node, 'outputsLibrary').map(entry => contact(entry, 'output')),
        parameters: [...items(node, 'commonParametrsLibrary').map(entry => parameter(entry, 'block-common')),
          ...items(node, 'instanceParametrsLibrary').map(entry => parameter(entry, 'instance'))],
        conditions: [...conditions(node, 'commonConditionsLibrary', 'block-common'),
          ...conditions(node, 'instanceConditionsLibrary', 'instance')],
        externalLibraryIds: list(field(node, 'extLibsIDs')).map(entry => ({ ...location(entry), value: value(entry) })),
        editor: { ...values(node, ['oldId', 'nodeId']), parameterView: location(field(node, 'userDataParametrsView')) } };
    }

    const exported = new Map();
    const formats = new Set();
    const legacyScopes = [];
    function addExport(node, read) {
      if (!exported.has(node.key)) {
        const block = read(node);
        exported.set(node.key, block);
        result.blocks.push(block);
      }
      return node.key;
    }
    function catalogueTree(node, parents = []) {
      if (node.type === LEGACY_GROUP) {
        return within(node, parents, trail => {
          const folder = as(field(node, 'typeClass', true), 'UserBlockFolderDescriptor');
          const entries = list(field(node, 'elements', true)).map(entry => catalogueTree(entry, trail));
          const siblings = entries.filter(entry => entry.format === 'legacy').map(entry => exported.get(entry.block));
          if (siblings.length) legacyScopes.push(siblings);
          return { ...location(node), kind: 'folder', descriptor: folder && identify(folder), ...values(folder, ['name']),
            items: entries };
        });
      }
      if (node.type === LEGACY_ELEMENT) {
        const candidate = field(node, 'typeClass', true);
        if (candidate?.type === FBD_BLOCK) {
          const opaque = { ...identify(candidate), ...values(candidate, ['name', 'label']) };
          result.opaqueBlocks.push(opaque);
          return { ...location(node), kind: 'opaque', format: 'fbd', opaque };
        }
        formats.add('legacy');
        const block = as(candidate, LEGACY_BLOCK);
        if (block) return { ...location(node), kind: 'block', format: 'legacy', block: addExport(block, legacyBlock) };
        return { ...location(node), incomplete: true };
      }
      if (node.type === PROFESSIONAL_ELEMENT) {
        formats.add('professional');
        return professionalContainer(node);
      }
      unsupported(node, 'элемент каталога');
      return location(node);
    }
    function professionalTree(node, parents = []) {
      if (node.type === PREFIX + 'LibraryesBlockInstancesFolder') {
        return within(node, parents, trail => ({ ...identify(node), kind: 'folder', ...values(node, ['name']),
          items: list(field(node, 'items', true)).map(entry => professionalTree(entry, trail)) }));
      }
      if (node.type === PROFESSIONAL_BLOCK) return { ...location(node), kind: 'block',
        block: addExport(node, entry => ({ ...professionalBlock(entry), instanceFolders: parents })) };
      unsupported(node, 'элемент библиотеки Professional');
      return location(node);
    }
    function professionalContainer(node) {
      const identity = { ...location(node), kind: 'folder', format: 'professional' };
      const main = as(field(node, 'mainBlock', true), PREFIX);
      if (!main) return { ...identity, incomplete: true };
      const metadata = as(field(main, 'mainParametrs', true), PREFIX + 'MainParametrs');
      const library = field(main, 'blockInstancesLibrary', true);
      const fragments = professionalCode(main, 'codeData', 'package');
      const shared = { ...identify(main), ...values(metadata, ['folderName']), description: text(field(metadata, 'info')),
        settings: { isReadOnly: bool(main, 'isReadOnly'), isAsStandart: bool(main, 'isAsStandart') },
        code: { fragments }, includes: includesInFragments(fragments),
        parameters: items(main, 'commonParametrsLibrary').map(entry => parameter(entry, 'package')),
        conditions: conditions(main, 'conditionsLibrary', 'package'),
        externalLibraries: items(main, 'commonExtLibsLibrary').map(entry => {
          if (entry.type === PREFIX + 'ExtLib') {
            field(entry, 'id', true);
            const content = as(field(entry, 'content', true), 'CodeUserBlockLibrary');
            return { ...identify(entry), library: content && readLibrary(content) };
          }
          unsupported(entry, 'внешняя библиотека Professional');
          return location(entry);
        }),
        editor: { blockView: location(field(library, 'userDataBlocksView')), positionStore: location(field(main, 'editorPositionStore')),
          templates: location(field(main, 'templates')) } };
      const entries = list(field(library, 'items', true)).map(entry => professionalTree(entry));
      const libraries = new Map();
      for (const entry of shared.externalLibraries) {
        const id = entry.logicalId?.value;
        if (!libraries.has(id)) libraries.set(id, []);
        libraries.get(id).push(entry.library);
      }
      const visit = entry => {
        const block = exported.get(entry.block);
        for (const link of block?.externalLibraryIds || []) {
          const matching = libraries.get(link.value);
          if (link.value === undefined || matching?.length !== 1 || !matching[0])
            report('error', 'EXTERNAL_LIBRARY_REFERENCE', 'Не удалось однозначно разрешить ссылку на вложенную библиотеку.', nodes[link.key]);
          else (block.libraries ??= []).push(matching[0]);
        }
        entry.items?.forEach(visit);
      };
      entries.forEach(visit);
      return { ...identity, shared, name: shared.folderName, items: entries };
    }
    const top = resolve(nodes[rootKey]);
    if (![LEGACY_ELEMENT, LEGACY_GROUP, PROFESSIONAL_ELEMENT].includes(top?.type)) {
      report('error', 'UNSUPPORTED_ROOT', 'Неподдерживаемый корневой объект SIXX: ' + (top?.type ?? 'без типа'), top);
      return;
    }
    result.tree = catalogueTree(top);
    result.format = formats.size > 1 ? 'mixed' : formats.values().next().value ?? 'legacy';
    result.shared = result.tree.shared;

    // Follow the graph, not names or XML containment, to recover reachable
    // historical definitions. Their contacts can point back to themselves.
    const visited = new Set(), pending = [rootKey];
    while (pending.length) {
      const node = resolve(nodes[pending.pop()]);
      if (!node || visited.has(node.key)) continue;
      visited.add(node.key);
      // Graph integrity was checked for every node. Do not reconstruct
      // historical definitions reachable only through a skipped FBD block.
      if (node.type === FBD_BLOCK) continue;
      for (let i = node.children.length - 1; i >= 0; i--) pending.push(node.children[i]);
      if (exported.has(node.key)) continue;
      if (node.type === LEGACY_BLOCK) result.relatedDefinitions.push(legacyBlock(node));
      if (node.type === PROFESSIONAL_BLOCK) result.relatedDefinitions.push(professionalBlock(node));
    }
    result.dependencies = legacyScopes.flatMap(blocks => legacyDependencies(blocks, report, nodes));
  }

  function legacyDependencies(blocks, report, nodes) {
    const providers = new Map();
    for (const block of blocks) {
      for (const fn of block.code.functions) {
        if (!fn.name || fn.body?.text === undefined) continue;
        if (!providers.has(fn.name)) providers.set(fn.name, new Map());
        const owners = providers.get(fn.name);
        if (!owners.has(block.key)) owners.set(block.key, []);
        owners.get(block.key).push(fn.key);
      }
    }
    const dependencies = [];
    for (const block of blocks) {
      const ownNames = new Set([...block.code.functions, ...block.code.declarations,
        ...block.inputs, ...block.outputs, ...block.parameters].map(item => item.name));
      const regions = [
        ['setup', block.code.setup, []], ['loop', block.code.loop, []],
        ...block.code.functions.map(fn => ['function', fn.body, fn.arguments ?? []])
      ];
      for (const [section, source, args] of regions) {
        if (!source?.text) continue;
        const argumentNames = new Set(args.map(arg => arg.name));
        const tokens = cppLexemes(source.text).filter(token => !/^\/[/*]/.test(token[0]));
        const qualified = i => ['.', '->', '::'].includes(tokens[i - 1]?.[0]);
        // An unqualified non-call use can declare or bind a local callable.
        // In that region keep the source but do not attribute its calls.
        const possibleLocals = new Set(tokens.filter(([symbol], i) =>
          providers.has(symbol) && !qualified(i) && tokens[i + 1]?.[0] !== '(').map(([symbol]) => symbol));
        for (let i = 0; i < tokens.length - 1; i++) {
          const [symbol] = tokens[i];
          const owners = providers.get(symbol);
          if (!owners || ownNames.has(symbol) || argumentNames.has(symbol) || possibleLocals.has(symbol) ||
              tokens[i + 1][0] !== '(' || qualified(i)) continue;
          const candidates = [...owners].map(([block, functions]) => ({ block, functions }));
          dependencies.push({ kind: 'cross-block-call', from: block.key, symbol, section,
            evidence: { key: source.key, offset: tokens[i].index }, candidates,
            target: candidates.length === 1 ? candidates[0].block : undefined });
          if (candidates.length > 1) report('warning', 'AMBIGUOUS_DEPENDENCY',
            'Несколько библиотечных блоков определяют ' + symbol + '.', nodes[source.key]);
        }
      }
    }
    return dependencies;
  }

  function parse(input, { DOMParser: Parser = root.DOMParser } = {}) {
    const source = {};
    const result = { source, format: undefined, graph: undefined, tree: undefined,
      blocks: [], opaqueBlocks: [], relatedDefinitions: [], dependencies: [], conditionFolders: [], diagnostics: [] };
    const report = (severity, code, message, node) => result.diagnostics.push({
      severity, code, message, key: node?.key, sixxId: node?.id, field: node?.name, reference: node?.ref
    });
    let bytes;
    if (ArrayBuffer.isView(input)) bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    else if (Object.prototype.toString.call(input) === '[object ArrayBuffer]') bytes = new Uint8Array(input);
    else report('error', 'INVALID_INPUT', 'Ожидались байты файла UBI/UBL.');
    if (!bytes) return result;
    source.bytes = bytes.slice();
    try {
      decode(source.bytes, source);
    } catch (error) {
      report('error', 'XML_ENCODING', error.message);
      return result;
    }
    // Ignore lookalikes in XML comments, processing instructions and CDATA.
    if (Array.from(source.xml.matchAll(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE\b/gi))
        .some(match => /^<!DOCTYPE\b/i.test(match[0]))) {
      report('error', 'XML_DTD', 'DTD и внешние сущности в UBI/UBL не поддерживаются.');
      return result;
    }
    if (typeof Parser !== 'function') {
      report('error', 'XML_PARSER_UNAVAILABLE', 'Для разбора XML требуется DOMParser.');
      return result;
    }
    let document;
    try {
      document = new Parser().parseFromString(source.xml, 'application/xml');
    } catch (error) {
      report('error', 'INVALID_XML', error.message);
      return result;
    }
    if (!document.documentElement || document.documentElement.localName === 'parsererror') {
      report('error', 'INVALID_XML', document.documentElement?.textContent || 'XML не содержит корневого элемента.');
      return result;
    }
    result.graph = buildGraph(document, report);
    extract(result, report);
    for (const diagnostic of result.diagnostics) {
      const path = [];
      for (let node = result.graph.nodes[diagnostic.key]; node; node = result.graph.nodes[node.parent]) {
        path.push((node.name ?? node.type ?? 'sixx.object') + (node.id === undefined ? '' : '[' + node.id + ']'));
      }
      if (path.length) diagnostic.path = path.reverse().join('/');
    }
    return result;
  }

  const api = { parse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ino2ubiReverseParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
