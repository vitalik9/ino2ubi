/* Project projection for the lossless UBI/UBL reader. Imported sketches are
 * editable C++ reconstructions. The source archive is a separate project field. */
(function (root) {
  'use strict';

  const types = new Map([
    ['Boolean', 'bool'], ['Byte', 'byte'], ['Char', 'char'], ['Integer', 'int'],
    ['Long', 'long'], ['UnsignedLong', 'unsigned long'], ['Float', 'float'], ['String', 'String']
  ].map(([name, type]) => [name + 'DataType', type]));
  const reserved = new Set(('alignas alignof and asm auto bool break case catch char char8_t char16_t char32_t class ' +
    'concept const consteval constexpr constinit continue co_await co_return co_yield decltype default delete do double ' +
    'else enum explicit export extern false float for friend goto if inline int long mutable namespace new noexcept ' +
    'not nullptr operator or private protected public register reinterpret_cast requires return short signed sizeof ' +
    'static static_assert static_cast struct switch template this thread_local throw true try typedef typeid typename ' +
    'union unsigned using virtual void volatile wchar_t while xor setup loop').split(' '));
  const identifier = name => /^[A-Za-z_]\w*$/.test(name ?? '') && !name.startsWith('__') && !reserved.has(name);
  const normal = text => text.replace(/\r\n?/g, '\n');
  const textLine = value => String(value ?? '').replace(/\s+/g, ' ').replace(/\|/g, '/').trim();
  const title = block => block.label || block.name || 'Блок ' + block.sixxId;
  const emptyState = () => root.parseArduinoCode('');
  const legacyExportLimits = Object.freeze([
    'Межблочные вызовы сохранены. Генератор изолирует код блоков и не может перенести эти связи без изменений.',
    'Встроенные библиотеки сохранены в проекте. Экспорт Professional не переносит их в новый UBI.'
  ]);

  function choices(result) {
    if (result.opaqueBlocks?.length) {
      if (result.diagnostics.some(issue => issue.severity === 'error')) return [];
      const options = catalogueChoices(result);
      const keys = result.blocks.map(block => block.key);
      if (result.tree.type === 'BlocksLibraryGroup' &&
          root.ino2ubiNativePackage.recognize(result, keys) === 'opaque') {
        options.unshift({ title: 'Полный каталог «' + (result.tree.name || 'UBL') + '» (без изменения FBD)',
          keys, tree: result.tree, entry: result.tree.key, package: true, activeId: keys[0] });
      }
      return options;
    }
    if (result.format === 'mixed') return catalogueChoices(result);
    const byKey = new Map(result.blocks.map(block => [block.key, block]));
    const options = [];
    function visit(node, shared, container) {
      const block = byKey.get(node.block);
      if (block) {
        options.push({ title: title(block), keys: [block.key], tree: node, shared, container });
        return [block.key];
      }
      const childOptions = options.length;
      const ownShared = node.shared || shared;
      const keys = (node.items || []).flatMap(child => visit(child, ownShared, node.shared ? node : container));
      const legacyKeys = (node.items || []).filter(child => child.format === 'legacy' && byKey.has(child.block))
        .map(child => child.block);
      const hasShared = ownShared?.parameters.length || ownShared?.conditions.length || ownShared?.code.fragments.length ||
        ownShared?.externalLibraries.length || ownShared?.description?.text;
      if (node.shared && (keys.length > 1 || hasShared || node.items.some(child => child.kind === 'folder'))) {
        options.splice(childOptions, 0, { title: 'Пакет «' + node.name + '»', keys, tree: node, shared: node.shared, package: true });
      } else if (legacyKeys.length > 1) {
        options.splice(childOptions, 0, { title: 'Пакет «' + (node.name || 'UBL') + '»', keys: legacyKeys, tree: node, package: true });
      } else if (!node.shared && node === result.tree && keys.length > 1 && result.format === 'professional') {
        options.splice(childOptions, 0, { title: 'Полный каталог «' + (node.name || 'UBL') + '»',
          keys, tree: node, package: true });
      }
      return keys;
    }
    if (result.tree) visit(result.tree);
    for (const option of options) {
      if (option.container && root.ino2ubiNativePackage?.protectedProfessional(result)) {
        const complete = options.find(candidate => candidate.tree === option.container);
        if (complete) {
          option.activeId = option.keys[0];
          option.keys = complete.keys;
          option.tree = complete.tree;
          option.package = true;
        }
      }
      const keys = new Set(option.keys);
      for (const key of keys) {
        for (const link of result.dependencies.filter(edge => edge.from === key)) {
          for (const candidate of link.candidates) keys.add(candidate.block);
        }
      }
      if (keys.size !== option.keys.length) {
        option.title += ' (со связанными блоками)';
        option.keys = result.blocks.filter(block => keys.has(block.key)).map(block => block.key);
        option.package = true;
      }
    }
    return options;
  }

  function catalogueChoices(result) {
    const { scopes, groups, parent, edges } = root.ino2ubiNativePackage.catalogueScopes(result);
    const blocks = new Map(result.blocks.map(block => [block.key, block]));
    const keysOf = node => node.block === undefined ? (node.items || []).flatMap(keysOf) : [node.block];
    const options = [];
    function add(entry, selected, activeId, caption, depth) {
      const scopeKeys = new Set(selected.map(node => node.key));
      for (const key of scopeKeys) for (const dependency of edges.get(key)) scopeKeys.add(dependency);
      const scopeNodes = scopes.filter(node => scopeKeys.has(node.key));
      const keys = scopeNodes.flatMap(keysOf);
      if (!keys.length) return;
      let scopeRoot = scopeNodes[0];
      while (scopeNodes.length > 1 && !scopeNodes.every(node => groups.get(scopeRoot.key)?.members.includes(node)))
        scopeRoot = groups.get(parent.get(scopeRoot.key)).node;
      if (entry.type === 'BlocksLibraryGroup' && groups.get(entry.key).members.every(node => scopeKeys.has(node.key)) &&
          scopeNodes.every(node => groups.get(entry.key).members.includes(node))) scopeRoot = entry;
      options.push({ title: caption + (scopeNodes.length > selected.length ? ' (со связанными блоками)' : ''),
        keys, tree: scopeRoot, entry: entry.key, depth, activeId: activeId ?? keys[0], scopeKeys: [...scopeKeys], scopeNodes, scopeRoot });
    }
    function visit(node, depth, scope) {
      const block = blocks.get(node.block);
      if (node.shared) {
        const keys = keysOf(node);
        const name = node.name || (keys.length === 1 ? blocks.get(keys[0]).name || title(blocks.get(keys[0])) : 'Professional');
        add(node, [node], keys[0], 'Пакет «' + name + '» · блоков: ' + keys.length, depth);
        node.items.forEach(child => visit(child, depth + 1, node));
      } else if (block) add(node, [scope || node], block.key, block.name || title(block), depth);
      else {
        const group = groups.get(node.key);
        if (group?.members.length && node !== result.tree && new Set(group.members.map(item => item.format)).size === 1)
          add(node, group.members, undefined, 'Группа «' + (node.name || 'UBL') + '» · блоков: ' + group.members.flatMap(keysOf).length, depth);
        node.items?.forEach(child => visit(child, depth + 1, scope));
      }
    }
    visit(result.tree, 0);
    return options;
  }

  function select(result, option) {
    if (!option?.scopeNodes) return { result, option };
    const scoped = root.ino2ubiNativePackage.isolate(result, option);
    const errors = scoped.diagnostics.filter(issue => issue.severity === 'error');
    if (errors.length)
      throw Object.assign(new Error('Выбранный блок или пакет содержит повреждённую либо неподдерживаемую структуру.'), {
        importDetails: errors.map(issue => issue.message + (issue.path ? ' ' + issue.path : ''))
      });
    const active = result.graph.nodes[option.activeId].id;
    return { result: scoped, option: { tree: scoped.tree, shared: scoped.tree.shared, package: true,
      activeId: scoped.blocks.find(block => block.sixxId === active)?.key, keys: scoped.blocks.map(block => block.key),
      scopedBasic: scoped.format === 'legacy', scopedProfessional: scoped.format === 'professional' } };
  }

  function encode(bytes) {
    let binary = '';
    for (let pos = 0; pos < bytes.length; pos += 0x6000) {
      binary += String.fromCharCode(...bytes.subarray(pos, pos + 0x6000));
    }
    return root.btoa(binary);
  }

  function decode(base64) {
    return Uint8Array.from(root.atob(base64), char => char.charCodeAt(0));
  }

  function validateArchive(archive) {
    const strings = items => Array.isArray(items) && items.every(item => typeof item === 'string');
    const key = value => Number.isSafeInteger(value) && value >= 0;
    if (!archive || archive.format !== 'ubi-import-v1' || typeof archive.filename !== 'string' ||
        typeof archive.original !== 'string' || !archive.original.length ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(archive.original) || archive.original.length % 4 ||
        !strings(archive.notices) || !strings(archive.blockers) || !strings(archive.headers) ||
        (archive.scopedBasic !== undefined && typeof archive.scopedBasic !== 'boolean') ||
        (archive.scopedProfessional !== undefined && typeof archive.scopedProfessional !== 'boolean') ||
        (archive.physicalPinProjection !== undefined && typeof archive.physicalPinProjection !== 'boolean') ||
        (archive.specialArrayProjection !== undefined && typeof archive.specialArrayProjection !== 'boolean') ||
        (archive.physicalPinEdits !== undefined && (!Array.isArray(archive.physicalPinEdits) ||
          !archive.physicalPinEdits.every(edit => edit && typeof edit.blockId === 'string' && !!edit.blockId &&
            (edit.pinId === undefined || (typeof edit.pinId === 'string' && !!edit.pinId)) &&
            root.ino2ubiProfessional.physicalPinName(edit.name)))) ||
        (archive.specialArrayEdits !== undefined && (!Array.isArray(archive.specialArrayEdits) ||
          !archive.specialArrayEdits.every(edit => edit && typeof edit.blockId === 'string' && !!edit.blockId &&
            root.ino2ubiProfessional.physicalPinName(edit.name) &&
            (edit.arrayId === undefined ? root.ino2ubiProfessional.arrayFilterClass(edit.filter) :
              typeof edit.arrayId === 'string' && !!edit.arrayId && edit.filter === undefined) &&
            Object.keys(edit).every(key => ['blockId', 'name', 'arrayId', 'filter'].includes(key))))) ||
        (archive.nativeFragmentEdits !== undefined && (!Array.isArray(archive.nativeFragmentEdits) ||
          !archive.nativeFragmentEdits.every(edit => edit &&
            typeof edit.blockId === 'string' && !!edit.blockId &&
            typeof edit.fragmentId === 'string' && !!edit.fragmentId &&
            key(edit.tokenIndex) && typeof edit.before === 'string' && typeof edit.text === 'string' &&
            Object.keys(edit).every(name => ['blockId', 'fragmentId', 'tokenIndex', 'before', 'text'].includes(name))))) ||
        (archive.nestedProjection !== undefined && typeof archive.nestedProjection !== 'boolean') ||
        (archive.standaloneCodeProjection !== undefined && typeof archive.standaloneCodeProjection !== 'boolean') ||
        !Array.isArray(archive.blocks) || !archive.blocks.every(block => block && key(block.key) && typeof block.name === 'string') ||
        !Array.isArray(archive.files) || !archive.files.every(file => file && key(file.key) && typeof file.path === 'string') ||
        !Array.isArray(archive.links) || !archive.links.every(link => link && key(link.from) &&
          typeof link.symbol === 'string' && Array.isArray(link.targets) && link.targets.every(key))) {
      throw new Error('Повреждены сохранённые данные импорта UBI/UBL.');
    }
  }

  // The original archive is the only authority for embedded bytes. The JSON
  // attachment list is an index, not a second editable copy of the library.
  const libraryTransferNotice = 'Встроенные библиотеки будут перенесены в новый Code Professional UBI.';
  function standaloneLibraryPlan(result, blockKey) {
    const block = result.blocks.find(item => item.key === blockKey);
    if (result.format !== 'legacy' || result.tree?.kind !== 'block' || result.tree.block !== blockKey ||
        result.blocks.length !== 1 || result.dependencies.length || result.opaqueBlocks.length ||
        result.diagnostics.some(issue => issue.severity === 'error') || !block) return null;
    const nodes = result.graph.nodes;
    const files = [], paths = new Set(), visited = new Set();
    const fail = () => { throw new Error('Неподдерживаемая структура встроенной библиотеки. Исходный UBI сохранён.'); };
    function node(key, type, name) {
      const value = nodes[key];
      if (!value || value.ref !== undefined || value.type !== type || value.name !== name || visited.has(key)) fail();
      visited.add(key);
      return value;
    }
    function fields(value, required, optional = []) {
      const map = new Map();
      if (value.text.trim()) fail();
      for (const key of value.children) {
        const name = nodes[key]?.name;
        if (!required.includes(name) && !optional.includes(name) || map.has(name)) fail();
        map.set(name, key);
      }
      if (required.some(name => !map.has(name))) fail();
      return map;
    }
    function scalar(key, type, name) {
      const value = node(key, type, name);
      if (value.children.length) fail();
      return value.text;
    }
    function directoryEntry(key, parent, fieldName, depth = 0) {
      const type = nodes[key]?.type;
      if (depth > 128 || !['VirtualDirectory', 'VirtualFile'].includes(type)) fail();
      const value = node(key, type, fieldName);
      const map = fields(value, ['name', 'contents'], ['extension']);
      const name = scalar(map.get('name'), 'String', 'name');
      const extension = map.has('extension') ? scalar(map.get('extension'), 'String', 'extension') : undefined;
      const segment = name + (extension ?? '');
      if (!name || !segment || segment === '.' || segment === '..' || /[\\/\x00-\x1f]/.test(segment)) fail();
      const path = parent ? parent + '/' + segment : segment;
      const pathKey = path.toLowerCase();
      if (paths.has(pathKey)) fail();
      paths.add(pathKey);
      if (type === 'VirtualDirectory') {
        const collection = node(map.get('contents'), 'OrderedCollection', 'contents');
        if (collection.text.trim()) fail();
        return { type, name, extension, entries: collection.children.map(child => directoryEntry(child, path, undefined, depth + 1)) };
      }
      const hex = scalar(map.get('contents'), 'ByteArray', 'contents');
      if (!/^(?:[\da-f]{2})*$/i.test(hex)) fail();
      files.push({ key: map.get('contents'), path });
      return { type, name, extension, hex };
    }
    const libraries = block.libraries.map(library => {
      const value = node(library.key, 'CodeUserBlockLibrary', undefined);
      const map = fields(value, ['directory']);
      if (nodes[map.get('directory')]?.type !== 'VirtualDirectory') fail();
      return directoryEntry(map.get('directory'), '', 'directory');
    });
    return { libraries, files };
  }

  function archiveLibraries(archive, result) {
    if (!archive) return [];
    validateArchive(archive);
    result ??= root.ino2ubiReverseParser.parse(decode(archive.original));
    if (result.diagnostics.some(issue => issue.severity === 'error'))
      throw new Error('Повреждён исходный UBI/UBL: перенос библиотек невозможен.');
    const selected = result.blocks.filter(block => archive.blocks.some(entry => entry.key === block.key));
    if (!selected.length || selected.length !== archive.blocks.length)
      throw new Error('Выбранные блоки не соответствуют исходному UBI/UBL.');
    if (!archive.files.length && !selected.some(block => block.libraries?.length)) return [];
    const plan = archive.blocks.length === 1 && !archive.links.length && !archive.scopedBasic && !archive.scopedProfessional &&
      standaloneLibraryPlan(result, archive.blocks[0].key);
    if (!plan || !plan.libraries.length || JSON.stringify(plan.files) !== JSON.stringify(archive.files))
      throw new Error('Не удалось однозначно восстановить встроенные библиотеки из исходного UBI.');
    return plan.libraries;
  }

  function restoreStandaloneLibraryArchive(archive) {
    try {
      if (archiveLibraries(archive).length) return { ...archive,
        blockers: archive.blockers.filter(message => message !== legacyExportLimits[1]),
        notices: [...new Set([...archive.notices, libraryTransferNotice])] };
    } catch (_) { /* Existing blockers remain; export verifies the archive again. */ }
    return archive;
  }

  function flatten(items, folders = []) {
    return items.flatMap(item => item.kind === 'folder' ? flatten(item.items, [...folders, item.name]) : [{ item, folders }]);
  }

  function settings(state, parameter, folders, problem) {
    const { name, form, description } = parameter;
    const info = { scope: parameter.scope === 'package' || parameter.scope === 'block-common' ? 'common' : 'instance',
      folder: folders, description: description?.text ?? parameter.comment?.text ?? parameter.adapter?.comment?.text ?? '',
      descriptionFormat: description?.type === 'Text' ? 'text' : 'string',
      isInsertWithoutBrackets: parameter.isInsertWithoutBrackets ?? parameter.pasteWithoutBrackets ?? false };
    if (form) {
      info.species = form.kind;
      info.minimumValue = form.minimumValue;
      info.maximumValue = form.maximumValue;
      if (form.kind === 'checkbox') {
        info.checkboxText = form.text;
        info.default = form.isEnabledByDefault;
      } else if (form.kind === 'input') {
        info.default = form.defaultValue;
      } else if (['radio', 'select'].includes(form.kind)) {
        const options = [form.choices, form.booleanChoices].filter(list => list.some(choice => choice.isDefault || choice.text));
        const selected = options[0] || [];
        const signature = list => JSON.stringify(list.map(choice => [choice.value, choice.text, choice.isDefault]));
        const defaults = selected.filter(choice => choice.isDefault);
        if (defaults.length !== 1 || (options.length > 1 && signature(options[0]) !== signature(options[1]))) {
          problem('Параметр «' + name + '»: варианты или значение по умолчанию неоднозначны.', true);
        }
        info.choices = selected.map(choice => ({ value: choice.value, label: choice.text }));
        if (defaults.length === 1) info.default = defaults[0].value;
      } else problem('Форму параметра «' + name + '» нельзя перенести в редактор.', true);
    } else if (parameter.hasDefaultValue !== undefined) {
      info.default = parameter.defaultValue;
      if (parameter.bounds?.hasLower) info.minimumValue = parameter.bounds.lower;
      if (parameter.bounds?.hasUpper) info.maximumValue = parameter.bounds.upper;
      if (state.type === 'bool') {
        info.species = 'checkbox';
        delete info.minimumValue;
        delete info.maximumValue;
      }
      if (!parameter.hasDefaultValue) problem('Параметр «' + name + '» не имеет дефолта в UBL.', true);
      if (parameter.currentValue !== undefined) problem('Текущее значение «' + name + '» сохранено во вложенном UBL.');
    }
    if (info.default === undefined) problem('Для параметра «' + name + '» не удалось перенести значение по умолчанию.', true);
    return info;
  }

  function literal(value, type) {
    if (value === undefined) return undefined;
    if (type === 'String') {
      return '"' + String(value).replace(/["\\\u0000-\u001f\u007f]/g, char =>
        char === '"' || char === '\\' ? '\\' + char : '\\' + char.charCodeAt(0).toString(8).padStart(3, '0')) + '"';
    }
    return String(value);
  }

  function normalizeCode(source, problem) {
    if (source.includes('\r') && Array.from(root.cppLexemes(source)).some(token => token.kind === 'raw' && token.text.includes('\r'))) {
      problem('Редактор нормализует CR внутри сырого литерала. Точные байты сохранены в исходном UBI/UBL.', true);
    }
    return normal(source);
  }

  // Basic stores references as plain text, not UUID tags. Only repair unique,
  // unmistakably non-C++ multiword Cyrillic parameter labels; all other
  // renames retain the existing safety blocker.
  function legacyParameterLabel(item, role, indexed) {
    const name = item.name ?? '';
    return role === 'parameter' && /[\u0400-\u04ff]/.test(name) &&
      /^[\p{L}_][\p{L}\p{N}_]*(?: +[\p{L}\p{N}_]+)+$/u.test(name) &&
      indexed.filter(entry => entry.item.name === name).length === 1;
  }

  function prepareSymbols(context, inherited, problem, physicalPinProjection = false) {
    const names = new Map(inherited.names);
    const conditionNames = new Map(inherited.conditionNames);
    const opaqueConditions = new Set(inherited.opaqueConditions);
    const vars = new Map();
    const physicalPins = new Map(inherited.physicalPins);
    const legacy = context.format === 'legacy';
    const fragments = context.code?.fragments ?? [];
    const text = fragments.flatMap(fragment => fragment.tokens.filter(token => token.kind === 'text').map(token => token.text ?? '')).join('\n');
    const used = new Set(names.values());
    const taken = new Set(root.cppTokens(text).map(token => token.text));
    const indexed = [...(context.inputs || []).map(item => ({ item })),
      ...(context.outputs || []).map(item => ({ item })), ...flatten(context.parameters || [])];
    // Pin names must keep priority over labels from parameter objects.
    for (const { item, folders } of indexed) {
      const role = folders ? 'parameter' : (item.role || (item.isInput ? 'input' : 'output'));
      if (item.kind === 'special-array') continue;
      if (physicalPinProjection && item.kind === 'physical-pin') {
        // A display-only token, not a C++ variable, constant or assigned GPIO.
        let key = 'ubi_physical_pin_' + item.key;
        while (used.has(key) || taken.has(key)) key += '_';
        used.add(key);
        physicalPins.set(item.key, key);
        continue;
      }
      const type = types.get(item.dataType?.type?.replace(/ class$/, ''));
      if (!type) {
        problem('Тип «' + (item.dataType?.type ?? '?') + '» для «' + (item.name ?? '?') + '» сохранён в архиве.', true);
        continue;
      }
      const original = item.name;
      let name = original;
      if (!identifier(name) || used.has(name) || (!legacy && role === 'parameter' && taken.has(name))) {
        let index = vars.size + 1;
        do { name = 'ubi_' + role + '_' + index++; } while (taken.has(name) || used.has(name));
        problem('Для «' + original + '» назначен C++-ключ ' + name + '.', (legacy && !legacyParameterLabel(item, role, indexed)) || role !== 'parameter');
      }
      names.set(item.key, name);
      used.add(name);
      const info = { role, type, alias: item.label ?? original ?? name };
      if (role === 'parameter') Object.assign(info, settings(info, item, folders, problem));
      else if (item.isNot || item.hasVariable === false || item.code?.some(token => token.kind !== 'text' || token.text?.trim())) {
        problem('Особые настройки контакта «' + original + '» сохранены только в архиве.', true);
      }
      vars.set(name, { item, info });
    }
    const declaredConditions = new Set(conditionNames.values());
    for (const condition of context.conditions || []) {
      let name = condition.name?.trim();
      if (!name || declaredConditions.has(name)) {
        let serial = condition.key;
        do { name = 'Условие UBI ' + serial++; } while (declaredConditions.has(name));
        problem('Для условия назначено имя «' + name + '».');
      }
      conditionNames.set(condition.key, name);
      declaredConditions.add(name);
    }
    function binding(item) {
      const type = item.conditionType ?? 'none';
      if (type === 'none') return { conditionType: type };
      const condition = conditionNames.get(item.condition?.key);
      if (condition && ['true', 'false'].includes(type)) return { conditionType: type, condition };
      problem('Не удалось привязать условие «' + (item.name || item.codeName || item.key) + '».', true);
      return { conditionType: 'none' };
    }
    function parts(items) {
      return items.flatMap(part => {
        if (part.kind === 'link') return part.operator === undefined ? [] : [part.operator];
        if (part.kind === 'group') return [{ parts: parts(part.parts), not: part.isNot ?? false }];
        const parameter = names.get(part.operand?.target?.key);
        if (part.kind === 'comparison' && parameter && part.comparison && part.value !== undefined) {
          return [{ parameter, operator: part.comparison, value: part.value, not: part.isNot ?? false }];
        }
        throw new Error(part.operand?.kind === 'controller' ?
          'параметр контроллера доступен только для чтения · ' + part.operand.path :
          'неподдерживаемый операнд или сравнение');
      });
    }
    const conditions = [];
    for (const condition of context.conditions || []) {
      try {
        const expression = parts(condition.parts ?? []);
        if (!expression.length) throw new Error('пустое выражение');
        conditions.push({ name: conditionNames.get(condition.key), scope: condition.scope === 'instance' ? 'instance' : 'common',
          parts: expression });
      } catch (error) {
        opaqueConditions.add(condition.key);
        problem('Условие «' + condition.name + '»: ' + error.message + '.', true);
      }
    }
    for (const { item, info } of vars.values()) Object.assign(info, binding(item));
    return { names, conditionNames, opaqueConditions, vars, conditions, binding, physicalPins,
      specialArrayProjection: inherited.specialArrayProjection };
  }

  function restoreFragments(context, symbols, problem) {
    const commonNames = new Set();
    const parts = [];
    for (const fragment of context.code.fragments) {
      let source = '';
      let complete = true;
      for (const token of fragment.tokens) {
        if (token.isComment || token.isTextConstant) {
          problem('Фрагмент «' + (fragment.codeName || fragment.key) + '» содержит нативные свойства текста или комментария.', true);
        }
        const tag = token.tag;
        if (token.kind === 'text' && token.text !== undefined) { source += token.text; continue; }
        if (tag?.kind === 'contact' || tag?.kind === 'parameter') {
          const name = symbols.names.get(tag.target?.key);
          if (name) { source += name; continue; }
        } else if (tag?.kind === 'physical-pin' && symbols.physicalPins.has(tag.target?.key)) {
          source += symbols.physicalPins.get(tag.target.key) + ' /* FLProg: physical pin ' +
            String(tag.targetName ?? '').replace(/\*\//g, '* /').replace(/[\r\n]/g, ' ') + ' */';
          complete = false; // A real GPIO is resolved by FLProg, never by the projection.
          continue;
        } else if (tag?.kind === 'special-array' && symbols.specialArrayProjection && tag.target) {
          const selector = ['name', 'size', 'type'].includes(tag.selector) ? tag.selector : 'tag';
          const label = [tag.targetName, tag.selector].join(' · ').replace(/\*\//g, '* /').replace(/[\r\n]/g, ' ');
          source += 'ubi_special_array_' + tag.target.key + '_' + selector + ' /* FLProg: ' + label + ' */';
          complete = false;
          continue;
        } else if (tag?.kind === 'instance-uuid' && tag.target?.key === context.key &&
                   /[A-Za-z_]\w*_$/.test(source)) {
          source = source.slice(0, -1);
          continue;
        } else if (tag?.kind === 'multiblock-uuid') {
          const name = /[A-Za-z_]\w*$/.exec(source)?.[0];
          if (name) { commonNames.add(name); continue; }
        }
        source += '/* тег UBI сохранён в архиве */';
        complete = false;
      }
      if (fragment.hostSection !== fragment.section || fragment.hostPosition !== fragment.position || fragment.isNotViewInclude) {
        problem('Особые настройки размещения фрагмента «' + (fragment.codeName || fragment.key) + '».', true);
      }
      if (fragment.additionalPlacements?.length)
        problem('Фрагмент «' + (fragment.codeName || fragment.key) + '» имеет несколько размещений. Все ссылки сохранены в нативном блоке.', true);
      if (!complete)
        problem('Фрагмент «' + (fragment.codeName || fragment.key) +
          '» восстановлен не полностью. Исходные теги доступны при нативном экспорте.', true);
      parts.push({ fragment, complete, source: normalizeCode(source, problem) });
    }
    const renamed = new Map();
    const used = new Set([...symbols.names.values(), ...parts.flatMap(part => root.cppTokens(part.source).map(token => token.text))]);
    let serial = 0;
    for (const part of parts) {
      let source = '', cursor = 0;
      for (const token of root.cppLexemes(part.source)) {
        if (token.kind || !/^__ino2ubi_(?:ble_param|string|numeric)_\w+$/.test(token.text)) continue;
        if (!renamed.has(token.text)) {
          let name;
          do { name = 'ubi_local_' + context.key + '_' + ++serial; } while (used.has(name));
          renamed.set(token.text, name);
          used.add(name);
          problem('Служебное имя ' + token.text + ' заменено на ' + name + ' в редактируемом коде.');
        }
        source += part.source.slice(cursor, token.pos) + renamed.get(token.text);
        cursor = token.pos + token.text.length;
      }
      part.source = source + part.source.slice(cursor);
    }
    return { parts, commonNames: new Set([...commonNames].map(name => renamed.get(name) ?? name)) };
  }

  const positionOrder = ['start', 'insert', 'stop', 'neitral'];
  const orderedParts = parts => [...parts].sort((a, b) =>
    positionOrder.indexOf(a.fragment.hostPosition) - positionOrder.indexOf(b.fragment.hostPosition));

  // A standalone Professional sketch may use arbitrary fragment names. Project
  // all its ordinary instance fragments into the Arduino entry points, not only
  // the names emitted by our own generator. Keep the native layout in the archive.
  // Fail closed: runtime order/conditional/shared code and native substitution
  // inside preprocessor directives cannot safely be flattened by this path.
  function standaloneCode(parts, commonNames, context, symbols) {
    if (!parts.length || commonNames.size || context.conditions?.length ||
        [...(context.inputs || []), ...(context.outputs || []), ...flatten(context.parameters || []).map(entry => entry.item)]
          .some(item => !symbols.names.has(item.key) || (item.conditionType ?? 'none') !== 'none' || item.kind === 'physical-pin' || item.kind === 'special-array' ||
            item.isNot || item.hasVariable === false || item.code?.some(token => token.kind !== 'text' || token.text?.trim()))) return null;
    const sections = ['declare', 'function', 'setup', 'loop'];
    if (parts.some(({ fragment, complete, source }) => {
      if (!complete || fragment.scope !== 'instance' || fragment.isCommon || fragment.isMain || fragment.isNotViewInclude ||
          fragment.additionalPlacements?.length || (fragment.conditionType ?? 'none') !== 'none' ||
          fragment.section !== fragment.hostSection || fragment.position !== fragment.hostPosition ||
          !sections.includes(fragment.hostSection) ||
          !root.ino2ubiProfessional.codePartPositions('instance', fragment.hostSection).includes(fragment.hostPosition) ||
          fragment.tokens.some(token => token.isComment || token.isTextConstant ||
            (token.kind !== 'text' && !['contact', 'parameter'].includes(token.tag?.kind)))) return true;
      const marked = fragment.tokens.map(token => token.kind === 'text' ? token.text ?? '' : '__INO2UBI_NATIVE_TAG__').join('');
      if (root.cppDirectives(marked).some(d => d.source.includes('__INO2UBI_NATIVE_TAG__'))) return true;
      return fragment.hostSection !== 'declare' && root.cppDirectives(source).some(d => d.kind === 'include');
    })) return null;
    const ordered = section => orderedParts(parts.filter(part => part.fragment.hostSection === section));
    const declarationText = ordered('declare').map(part => part.source).join('\n');
    // Move only the original leading, unconditional preprocessing prefix ahead
    // of the synthesized pin declarations. Never reorder a later include.
    let end = 0;
    for (const directive of root.cppDirectives(declarationText)) {
      if (root.maskComments(declarationText.slice(end, directive.position)).trim() ||
          directive.depth || !['include', 'define', 'undef', 'pragma'].includes(directive.kind)) break;
      end = directive.end;
    }
    if (root.cppDirectives(declarationText.slice(end)).some(d => d.kind === 'include')) return null;
    const prefix = declarationText.slice(0, end);
    const declare = declarationText.slice(end);
    return { prefix: prefix ? [prefix] : [], declare: [declare, ...ordered('function').map(part => part.source)],
      setup: ordered('setup').map(part => part.source), loop: ordered('loop').map(part => part.source),
      common: {}, codeParts: [], commonNames, localNames: [], mainFragments: parts.map(part => part.fragment.key),
      incomplete: false, standalone: true };
  }

  function professionalCode(context, symbols, problem, nested = false, standalone = false) {
    const { parts, commonNames } = restoreFragments(context, symbols, problem);
    const source = { prefix: [], declare: [], setup: [], loop: [] };
    const common = {};
    const codeParts = [];
    const mainFragments = [];
    const defaults = new Map([
      ['declare/stop/Объявления и функции', 'declare'], ['setup/stop/Инициализация', 'setup'],
      ['loop/stop/Основной цикл', 'loop']
    ]);
    const commonDefaults = new Set([
      'declare/stop/Общие объявления', 'declare/stop/Общие типы и константы',
      'setup/start/Общая инициализация', 'loop/start/Общий цикл', 'function/neitral/Общие функции'
    ]);
    const plainSection = section => parts.filter(({ fragment }) => fragment.scope === 'instance' && fragment.hostSection === section)
      .every(({ fragment, complete }) => complete && !fragment.additionalPlacements?.length &&
        !fragment.isNotViewInclude && !fragment.isCommon && fragment.section === section && fragment.position === fragment.hostPosition &&
        root.ino2ubiProfessional.codePartPositions('instance', section).includes(fragment.hostPosition) &&
        (fragment.conditionType ?? 'none') === 'none');
    // Sort within each scope and section, preserving the order of links in a position.
    const sections = ['declare', 'setup', 'loop', 'function'];
    const projected = nested ? ['block-common', 'instance'].flatMap(scope => sections.flatMap(section =>
      orderedParts(parts.filter(part => part.fragment.scope === scope && part.fragment.hostSection === section)))) : parts;
    for (const { fragment, complete, source: text } of projected) {
      const { hostSection: section, hostPosition: position, codeName, scope } = fragment;
      const binding = symbols.binding(fragment);
      if (nested && binding.conditionType === 'none' && ['true', 'false'].includes(fragment.conditionType)) {
        binding.conditionType = fragment.conditionType;
        binding.condition = 'Нативное условие UBI';
      }
      const key = [section, position, codeName].join('/');
      const standard = binding.conditionType === 'none' && (fragment.conditionType ?? 'none') === 'none';
      const librarySection = scope === 'block-common' && key === 'declare/start/Библиотеки';
      if (standard && librarySection && includesOnly(text)) {
        source.prefix.push(text);
      } else if (standard && scope === 'instance' && (!nested || complete) && !fragment.additionalPlacements?.length &&
          ((nested && section !== 'function' && plainSection(section)) ||
           (defaults.has(key) && !source[defaults.get(key)].length &&
            !codeParts.some(part => part.scope === 'instance' && part.section === section && part.position === position)))) {
        const body = section === 'declare' || !defaults.has(key) ? text : /^\{\n([\s\S]*)\n\}\n$/.exec(text)?.[1] ?? text;
        source[section].push(body);
        mainFragments.push(fragment.key);
      } else if (standard && scope !== 'instance' &&
          (commonDefaults.has(key) || (scope === 'package' && key === 'declare/start/Библиотеки'))) {
        common[section] = [common[section], text].filter(Boolean).join('\n');
      } else if (text.trim()) {
        codeParts.push({ name: codeName || 'Фрагмент UBI ' + fragment.key, section, position,
          scope: scope === 'instance' ? 'instance' : 'common', source: text, ...binding,
          ...(nested && { nativeKey: fragment.key,
            nativeReadOnly: !complete || Boolean(fragment.additionalPlacements?.length) ||
              symbols.opaqueConditions.has(fragment.condition?.key) ||
              (binding.conditionType !== 'none' && !symbols.conditionNames.has(fragment.condition?.key)) }),
          ...(symbols.specialArrayProjection && { nativeReadOnly: true }) });
      }
    }
    if (standalone && codeParts.length) {
      const full = standaloneCode(parts, commonNames, context, symbols);
      if (full) return full;
      problem('Полная реконструкция INO недоступна: нативные условия, теги или расположение фрагментов требуют отдельного представления.');
    }
    const declared = new Set(root.cppTokens([common.declare, common.function].filter(Boolean).join('\n')).map(token => token.text));
    const localNames = [...commonNames].filter(name => declared.has(name));
    if (localNames.length) common.symbols = localNames;
    return { ...source, common, codeParts, commonNames, localNames, mainFragments,
      incomplete: parts.some(part => !part.complete) };
  }

  function professionalContexts(tree) {
    const contexts = new Map();
    function visit(node, shared) {
      if (node.block !== undefined) contexts.set(node.block, shared);
      for (const child of node.items || []) visit(child, node.shared || shared);
    }
    visit(tree);
    return contexts;
  }

  function nativeLayout(result, blockId, packageScope, { original = false, blockKey, fragmentEdits = [] } = {}) {
    const layout = { common: { declare: [], setup: [], loop: [], function: [] } };
    if (!packageScope) layout.instance = { declare: [], setup: [], loop: [], function: [] };
    const block = result.blocks.find(block =>
      blockKey === undefined ? block.sixxId === blockId : block.key === blockKey);
    const parent = block && professionalContexts(result.tree).get(block.key);
    const context = packageScope ? result.tree.shared ?? (original ? parent : undefined) : block;
    if (!context) return layout;
    if (original) {
      if (context.format === 'legacy') {
        for (const [section, parts] of Object.entries({ declare: context.code.declarations,
          setup: [context.code.setup], loop: [context.code.loop], function: context.code.functions })) {
          layout.instance[section] = parts.filter(Boolean).map(part => ({
            name: part.name, text: part.text ?? '', unavailable: part.text === undefined
          }));
        }
        return layout;
      }
      const nodes = result.graph.nodes;
      const children = node => (node?.children || []).map(key => nodes[key]);
      const resolve = node => node && nodes[node.target ?? node.key];
      const field = (node, name) => resolve(children(node).find(child => child.name === name));
      const holders = [['startPart', 'start'], ['inseptPart', 'insert'], ['stopPart', 'stop'], ['codePart', 'neitral']];
      function addFragments(owner, sourceField, sectionLayout) {
        const fragments = new Map(owner.code.fragments.map(fragment => [fragment.key, fragment]));
        const data = field(nodes[owner.key], sourceField);
        // Use the actual SIXX slots so repeated placements appear in their original list order.
        for (const section of Object.keys(sectionLayout)) {
          const definition = field(data, section + 'Section');
          for (const [holder, position] of holders) {
            for (const slot of children(field(field(definition, holder), 'items'))) {
              const fragment = fragments.get(resolve(slot)?.key);
              if (!fragment) continue;
              const tags = [];
              let text = '';
              const edits = new Map(fragmentEdits.filter(edit =>
                edit.blockId === owner.sixxId && edit.fragmentId === fragment.sixxId)
                .map(edit => [edit.tokenIndex, edit]));
              for (const [index, token] of fragment.tokens.entries()) {
                if (token.kind === 'text' && token.text !== undefined) {
                  const edit = edits.get(index);
                  text += edit?.before === token.text ? edit.text : token.text;
                }
                else {
                  const tag = token.tag;
                  const label = tag?.kind === 'instance-uuid' ? 'UUID экземпляра' :
                    tag?.kind === 'multiblock-uuid' ? 'UUID пакета' :
                      [tag?.targetName || tag?.type || token.type || 'Объект SIXX', tag?.selector].filter(Boolean).join(' · ');
                  const display = '⟦' + label + '⟧';
                  tags.push({ start: text.length, end: text.length + display.length });
                  text += display;
                }
              }
              sectionLayout[section].push({ name: fragment.codeName, position, nativePosition: fragment.position,
                hiddenInclude: fragment.isNotViewInclude, text, tags, conditionType: fragment.conditionType,
                condition: field(nodes[fragment.condition?.key], 'name')?.text ||
                  (fragment.condition ? 'SIXX ' + (fragment.condition.sixxId ?? fragment.condition.key) : undefined) });
            }
          }
        }
      }
      if (packageScope) addFragments(context, 'codeData', layout.common);
      else {
        if (parent) {
          layout.package = { declare: [], setup: [], loop: [], function: [] };
          addFragments(parent, 'codeData', layout.package);
        }
        addFragments(context, 'commonCodeData', layout.common);
        addFragments(context, 'codeData', layout.instance);
      }
      return layout;
    }
    const ignore = () => {};
    const empty = { names: new Map(), conditionNames: new Map(), specialArrayProjection: true };
    const symbols = prepareSymbols(context, !packageScope && parent ? prepareSymbols(parent, empty, ignore, true) : empty, ignore, true);
    for (const { fragment, source } of orderedParts(restoreFragments(context, symbols, ignore).parts)) {
      const scope = fragment.scope === 'instance' ? 'instance' : 'common';
      layout[scope][fragment.hostSection].push({
        name: fragment.codeName, position: fragment.hostPosition, text: source,
        conditionType: fragment.conditionType,
        condition: symbols.conditionNames.get(fragment.condition?.key) || (fragment.condition ? 'Нативное условие UBI' : undefined)
      });
    }
    return layout;
  }

  function includesOnly(source) {
    const directives = root.cppDirectives(source);
    return directives.length > 0 && directives.every(directive => directive.kind === 'include') &&
      !root.maskNonCode(root.maskCppDirectives(source, directives)).trim();
  }

  function marker(info) {
    const role = { input: 'in', output: 'out', parameter: 'par' }[info.role];
    const alias = textLine(info.alias);
    const description = info.role === 'parameter' ? textLine(info.description) : '';
    return ' // ' + role + (alias || description || (info.role !== 'parameter' && info.alias === '') ? ': ' + alias : '') + (description ? ' | description: ' + description : '');
  }

  function legacyCode(block, symbols, problem) {
    const indexed = [...block.inputs, ...block.outputs, ...block.parameters].map(item => ({ item }));
    const aliases = [...symbols.vars].filter(([name, {item, info}]) => name !== item.name &&
      legacyParameterLabel(item, info.role, indexed)).map(([name, {item}]) => [item.name, name]);
    function rewrite(source) {
      if (!aliases.length || source === undefined) return source;
      const masked = root.maskNonCode(source);
      const directives = root.cppDirectives(source);
      const matches = [];
      for (const [label, key] of aliases) {
        for (let pos = masked.indexOf(label); pos !== -1; pos = masked.indexOf(label, pos + 1)) {
          const end = pos + label.length;
          if (/[\p{L}\p{N}_]/u.test(masked[pos - 1] ?? '') || /[\p{L}\p{N}_]/u.test(masked[end] ?? '')) continue;
          if (source.slice(pos, end) !== label) continue;
          if (directives.some(d => d.position < end && d.end > pos)) {
            problem('Ссылка на параметр «' + label + '» в директиве C++ неоднозначна.', true);
            continue;
          }
          matches.push({ pos, end, key });
        }
      }
      matches.sort((a, b) => a.pos - b.pos);
      if (matches.some((m, i) => i > 0 && matches[i - 1].end > m.pos)) {
        problem('Перекрывающиеся текстовые ссылки на параметры Basic.', true);
        return source;
      }
      for (const {pos, end, key} of matches.reverse()) source = source.slice(0, pos) + key + source.slice(end);
      return source;
    }
    const prefix = [], declare = [];
    for (const part of block.code.declarations) {
      if (part.text === undefined) continue;
      // Leading comments are not declarations and must not close the directive prefix.
      // Preserve the original order of real declarations and preprocessing directives.
      (declare.length || (root.maskComments(part.text).trim() && !part.define) ? declare : prefix).push(rewrite(part.text));
    }
    declare.push(...block.code.functions.map(part => rewrite(part.text)).filter(text => text !== undefined));
    return { prefix, declare, setup: [rewrite(block.code.setup?.text ?? '')], loop: [rewrite(block.code.loop?.text ?? '')],
      common: {}, codeParts: [], commonNames: [], localNames: [] };
  }

  const blocksContainProfessional = result => result.blocks.some(block => block.format === 'professional');

  function project(result, option, { filename, core, physicalPinProjection = true, specialArrayProjection = true }) {
    ({ result, option } = select(result, option));
    if (!option || result.diagnostics.some(item => item.severity === 'error')) {
      throw new Error('Повреждённый или неподдерживаемый файл UBI/UBL.');
    }
    const notices = new Set([
      'Код реконструирован из UBI/UBL. Оригинальный скетч и профиль платы в файле отсутствуют.',
      'Типы C++ выбраны по классам SIXX. Эквивалентные написания исходных типов могут различаться.'
    ]);
    const blockers = new Set();
    const nativeExport = root.ino2ubiNativePackage?.recognize(result, option.keys, option.scopedBasic, option.scopedProfessional);
    physicalPinProjection = physicalPinProjection && nativeExport === 'professional' &&
      root.ino2ubiNativePackage.physicalPinArchive(result);
    specialArrayProjection = specialArrayProjection && nativeExport === 'professional' &&
      root.ino2ubiNativePackage.specialArrayArchive(result);
    const preserved = nativeExport === 'opaque';
    const professional = nativeExport === 'professional' || (preserved && blocksContainProfessional(result));
    const problem = (message, block = false) => (block && !professional && !preserved ? blockers : notices).add(message);
    if (result.opaqueBlocks?.length) {
      notices.add('FBD пропущены при реконструкции: ' + result.opaqueBlocks.map(block => title(block)).join(', ') + '.');
      if (preserved) notices.add('Полный каталог экспортируется без изменений исходного файла, включая FBD. Для редактирования выберите отдельный независимый Code-блок или пакет.');
    }
    if (result.format === 'mixed' && !preserved) blockers.add('Каталог смешивает старые и Professional-блоки. Безопасный нативный экспорт такого каталога пока не поддерживается.');
    for (const issue of result.diagnostics) {
      const destination = !nativeExport || !root.ino2ubiNativePackage.nativeWarning(result, issue) ? blockers : notices;
      destination.add(issue.message + (issue.path ? ' ' + issue.path : ''));
    }
    if (nativeExport === 'professional' && root.ino2ubiNativePackage.physicalPinArchive(result))
      notices.add('Физические пины сохранены в нативном пакете. Редактируйте названия на вкладке «Переменные». Реконструкция C++ неполная.');
    if (specialArrayProjection)
      notices.add('Название специального массива можно изменить в его экземпляре. Теги и нативный код сохранены. Размер и элементы задаются в проекте FLProg.');
    const selected = new Set(option.keys);
    const blocks = result.blocks.filter(block => selected.has(block.key));
    if (!blocks.length || blocks.length !== selected.size) throw new Error('Выбранные блоки отсутствуют в UBI/UBL.');
    const nestedProjection = professional && option.nestedProjection !== false &&
      blocks.some(block => block.instanceFolders?.length);
    const standaloneProjection = nativeExport === 'professional' && option.standaloneCodeProjection !== false &&
      result.blocks.length === 1 && blocks.length === 1 && !nestedProjection && !result.diagnostics.length &&
      !result.dependencies.length;
    const links = result.dependencies.filter(link => selected.has(link.from)).map(link => ({
      from: link.from, symbol: link.symbol, targets: link.candidates.map(candidate => candidate.block)
    }));
    if (professional) for (const { from, symbol, targets } of root.ino2ubiNativePackage.professionalDependencies(result)) {
      if (!selected.has(from)) continue;
      if (targets.every(key => selected.has(key))) links.push({ from, symbol, targets });
      else problem('Вызов ' + symbol + '() находится в другом контейнере. Для экспорта выберите полный каталог .ubl.');
    }
    if (links.length && !nativeExport) problem(legacyExportLimits[0], true);
    const byContainer = professional ? professionalContexts(result.tree) : new Map();
    const contexts = [...new Set(blocks.map(block => byContainer.get(block.key)).filter(Boolean))];
    const headers = [...new Set([...blocks, ...contexts, ...(option.shared ? [option.shared] : [])].flatMap(block =>
      block.includes.map(include => include.header ?? include.directive)))];
    if (headers.some(header => /\.(?:h|hpp)$/i.test(header) && (blocks.some(block =>
      block.includes.some(include => include.header === header && include.style === 'quote')) ||
      option.shared?.includes.some(include => include.header === header && include.style === 'quote')))) {
      problem('Локальные заголовки из #include нужно предоставить отдельно, если их нет во вложениях.');
    }
    const files = new Map();
    function attachments(entry, parents = []) {
      if (!entry) return;
      const path = [...parents, (entry.name ?? '') + (entry.extension ?? '')];
      if (entry.entries) entry.entries.forEach(child => attachments(child, path));
      else if (entry.bytes) files.set(entry.contents.key, { key: entry.contents.key, path: path.join('/') });
    }
    for (const block of blocks) {
      for (const library of block.libraries ?? []) attachments(library.directory);
      if (block.externalLibraryIds?.length) problem('Нативные ссылки на внешние библиотеки Professional сохранены в архиве.', !professional);
    }
    for (const context of contexts) for (const entry of context.externalLibraries)
      attachments(entry.library?.directory);
    if (!nativeExport && (files.size || blocks.some(block => block.libraries?.length))) {
      let transfer;
      if (!option.package && !option.scopedBasic && !option.scopedProfessional && blocks.length === 1) {
        try { transfer = standaloneLibraryPlan(result, blocks[0].key); } catch (_) { /* Keep the safety restriction. */ }
      }
      if (transfer?.libraries.length && JSON.stringify(transfer.files) === JSON.stringify([...files.values()]))
        problem(libraryTransferNotice);
      else problem(legacyExportLimits[1], true);
    }
    if (professional && !preserved && !specialArrayProjection) problem('Нативные условия, настройки, параметры контроллера и непроецируемые фрагменты сохраняются только для чтения. Правки C++ переносятся в однозначно сопоставленные текстовые поля.');
    else if (nativeExport) problem(result.tree.kind === 'block' ?
      'Доступен повторный экспорт блока в исходном формате .ubi.' : 'Доступен повторный экспорт полного пакета в исходном формате .ubl.');
    if (option.shared?.externalLibraries.length) problem('Нативные внешние библиотеки сохранены в архиве.', !professional);
    const emptySymbols = { names: new Map(), conditionNames: new Map(), specialArrayProjection };
    const sharedSymbols = option.shared ? prepareSymbols(option.shared, emptySymbols, problem, physicalPinProjection) : emptySymbols;
    const shared = emptyState();
    let sharedNames = [];
    if (option.shared) {
      const rendered = professionalCode(option.shared, sharedSymbols, problem);
      sharedNames = rendered.localNames;
      if ([...rendered.commonNames].some(name => !sharedNames.includes(name))) problem('Общий UUID в пакете без переносимого объявления.', true);
      shared.variables = Object.fromEntries([...sharedSymbols.vars].map(([name, { info }]) => [name,
        info.type === 'String' && info.default !== undefined ? { ...info, default: '"' + info.default + '"' } : info]));
      shared.conditions = sharedSymbols.conditions;
      shared.codeParts = rendered.codeParts;
      shared.commonCode = rendered.common;
    }
    let standaloneCodeProjection = false;
    const workspaces = new Map(blocks.map(block => {
      const report = (message, hold) => problem(title(block) + ' · ' + message, hold);
      if (!nativeExport && block.label?.length > 32) report('Подпись блока длиннее 32 символов. Генератор сократит её при экспорте.', true);
      const context = byContainer.get(block.key);
      const parentSymbols = context && context !== option.shared ? prepareSymbols(context, emptySymbols, report, physicalPinProjection) : sharedSymbols;
      const symbols = prepareSymbols(block, parentSymbols, report, physicalPinProjection);
      const legacy = block.format === 'legacy';
      const nested = nestedProjection && block.instanceFolders?.length > 0;
      const flattenStandalone = standaloneProjection && !nested &&
        !(context?.code.fragments.length || context?.parameters.length || context?.conditions.length);
      const rendered = legacy ? legacyCode(block, symbols, report) : professionalCode(block, symbols, report, nested, flattenStandalone);
      if (rendered.standalone) standaloneCodeProjection = true;
      if ([...rendered.commonNames].some(name => !rendered.localNames.includes(name) && !sharedNames.includes(name))) {
        report('Общий UUID без переносимого объявления.', true);
      }
      const enPin = symbols.vars.get('En')?.info;
      const loop = rendered.loop.join('\n');
      const gate = /^if\s*\(En\)\s*\{\n([\s\S]*)\n\}\s*$/.exec(loop.trim());
      const unwrapGate = Boolean(enPin?.role === 'input' && enPin.type === 'bool' && gate && block.settings.hasEnableInput !== false);
      const en = block.settings.hasEnableInput === true || unwrapGate;
      if (unwrapGate && block.settings.hasEnableInput === undefined) report('Флажок En восстановлен по сохранённой обёртке Loop.');
      if (block.settings.hasEnableInput === true && !unwrapGate) report('В UBL задан флаг En без распознаваемой обёртки Loop.', true);
      if (block.settings.allowMultipleInstances === undefined) report('Режим экземпляров в файле отсутствует. Редактор показывает одиночный режим.', true);
      if (legacy && [...block.code.declarations, ...block.code.functions].some(part => part.text === undefined)) {
        report('Часть объявлений или функций доступна только в исходном UBL.', true);
      }
      const declarations = [...symbols.vars].map(([name, { info }]) => {
        const init = literal(info.default, info.type);
        return info.type + ' ' + name + (init === undefined ? '' : ' = ' + init) + ';' + marker(info);
      });
      const hint = nested && rendered.codeParts.length ?
        ['// Остальные нативные фрагменты и их условия доступны на вкладке «Код и условия».'] : [];
      if (nested && rendered.incomplete)
        hint.push('// Реконструкция неполная. Для сохранения всей логики используйте нативный экспорт.');
      const source = normalizeCode(['// Реконструкция из UBI/UBL', ...hint, ...rendered.prefix, ...declarations, ...rendered.declare,
        'void setup() {\n' + rendered.setup.join('\n') + '\n}',
        'void loop() {\n' + (unwrapGate ? gate[1] : loop) + '\n}', ''].join('\n'), report);
      const state = root.parseArduinoCode(source);
      for (const [name, { info }] of symbols.vars) {
        if (!Object.hasOwn(state.variables, name) || state.variables[name].role !== info.role) {
          report('Редактор не распознал объявление «' + name + '».', true);
          continue;
        }
        Object.assign(state.variables[name], info);
        if (info.type === 'String' && info.default !== undefined) state.variables[name].default = '"' + info.default + '"';
      }
      Object.assign(state, { conditions: symbols.conditions, codeParts: rendered.codeParts,
        commonCode: rendered.common, autoCommonCode: false, importLabel: block.label, importEnableContact: unwrapGate });
      if (nested || rendered.standalone) state.nativeMainFragments = rendered.mainFragments;
      return [block.key, { source, parsedSource: source, state, name: block.name || title(block),
        description: block.description?.text ?? '', en, multiple: block.settings.allowMultipleInstances === true, core }];
    }));
    const archive = { format: 'ubi-import-v1', filename, original: encode(result.source.bytes),
      ...(option.scopedBasic && { scopedBasic: true }), ...(option.scopedProfessional && { scopedProfessional: true }),
      ...(nestedProjection && { nestedProjection: true }),
      ...(standaloneCodeProjection && { standaloneCodeProjection: true }),
      ...(physicalPinProjection && { physicalPinProjection: true }),
      ...(specialArrayProjection && { specialArrayProjection: true }),
      notices: [...notices], blockers: [...blockers], links, headers, files: [...files.values()],
      blocks: blocks.map(block => ({ key: block.key, name: title(block) })) };
    const packageMode = professional || option.scopedBasic || option.package || blocks.length > 1 || shared.conditions?.length || Object.keys(shared.variables).length ||
      Object.keys(shared.commonCode ?? {}).length || option.shared?.description?.text || shared.codeParts?.length;
    if (!packageMode) return { workspace: { ...workspaces.get(blocks[0].key), reverseImport: archive } };
    let folderId = -1;
    const leaf = key => {
      const workspace = workspaces.get(key);
      return { id: key, name: workspace.name, workspace };
    };
    const attached = new Set();
    function nodes(node) {
      if (node.block !== undefined && workspaces.has(node.block) && !attached.has(node.block)) {
        attached.add(node.block);
        return [leaf(node.block)];
      }
      const children = (node.items || []).flatMap(nodes);
      return children.length ? [{ id: folderId--, name: node.name || 'Папка UBI', blocks: children }] : [];
    }
    const children = option.tree.kind === 'block' ? nodes(option.tree) : (option.tree.items || []).flatMap(nodes);
    children.push(...blocks.filter(block => !attached.has(block.key)).map(block => leaf(block.key)));
    return { package: { name: option.shared?.folderName || option.tree.name ||
      ((option.tree.kind === 'block' || option.scopedProfessional) && blocks.length === 1 && workspaces.get(blocks[0].key).name) ||
      filename.replace(/\.(ubi|ubl)$/i, ''),
      layout: children.some(node => node.blocks) ? 'tree' : 'flat', shared, blocks: children, reverseImport: archive },
      activeId: option.activeId ?? option.keys[0] };
  }

  // Reuse the reconstruction's symbol allocation without changing any saved state.
  function originalNames(result, blockKey, packageScope = false, physicalPinProjection = false) {
    const empty = { names: new Map(), conditionNames: new Map() };
    const ignore = () => {};
    const shared = result.tree.shared;
    const sharedSymbols = shared ? prepareSymbols(shared, empty, ignore, physicalPinProjection) : empty;
    if (packageScope) return new Map([...(sharedSymbols.vars || [])].map(([key, {item}]) => [key, item.name]));
    const block = result.blocks.find(block => block.key === blockKey);
    if (!block) return new Map();
    const parent = professionalContexts(result.tree).get(block.key);
    const inherited = parent && parent !== shared ? prepareSymbols(parent, empty, ignore, physicalPinProjection) : sharedSymbols;
    return new Map([...prepareSymbols(block, inherited, ignore, physicalPinProjection).vars].map(([key, {item}]) => [key, item.name]));
  }

  function nativeParameters(result, blockKey, packageScope, kind) {
    const context = packageScope ? result.tree.shared : result.blocks.find(block => block.key === blockKey);
    if (!context) return [];
    return flatten(context.parameters || []).filter(({ item }) => item.kind === kind).map(({ item, folders }) => ({ ...item, folders }));
  }
  function physicalPins(result, blockKey, packageScope = false) {
    return nativeParameters(result, blockKey, packageScope, 'physical-pin');
  }
  function specialArrays(result, blockKey, packageScope = false) {
    const own = nativeParameters(result, blockKey, packageScope, 'special-array');
    const parent = packageScope ? undefined : professionalContexts(result.tree).get(blockKey);
    if (!parent) return own;
    const shared = flatten(parent.parameters || []).filter(({ item }) => item.kind === 'special-array')
      .map(({ item, folders }) => ({ ...item, folders }));
    return [...new Map([...own, ...shared].map(array => [array.key, array])).values()];
  }

  root.ino2ubiReverseProject = { originalNames, physicalPins, specialArrays, choices, select, project, nativeLayout, validateArchive, decode, legacyExportLimits, archiveLibraries, restoreStandaloneLibraryArchive };
})(window);
