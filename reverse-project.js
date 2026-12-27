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
    if (result.tree?.type === 'BlocksLibraryGroup' || result.format === 'mixed') return catalogueChoices(result);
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
      if (entry === result.tree && !result.opaqueBlocks?.length && result.format !== 'mixed' && scopeNodes.length === scopes.length) {
        const title = (result.format === 'legacy' ? 'Пакет' : 'Полный каталог') + ' «' + (entry.name || 'UBL') + '»';
        const mode = root.ino2ubiNativePackage.recognize(result, keys);
        options.push({ title, keys, tree: entry, entry: entry.key, package: true,
          activeId: activeId ?? keys[0], ...(result.format === 'legacy' && !mode && { scopedBasic: true }) });
        return;
      }
      options.push({ title: caption + (scopeNodes.length > selected.length ? ' (со связанными блоками)' : ''),
        keys, tree: scopeRoot, entry: entry.key, individual: entry.block !== undefined,
        depth, activeId: activeId ?? keys[0], scopeKeys: [...scopeKeys], scopeNodes, scopeRoot });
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
        if (group?.members.length && (node !== result.tree || !result.opaqueBlocks?.length) &&
            new Set(group.members.map(item => item.format)).size === 1)
          add(node, group.members, undefined, 'Группа «' + (node.name || 'UBL') + '» · блоков: ' + group.members.flatMap(keysOf).length, depth);
        node.items?.forEach(child => visit(child, depth + 1, scope));
      }
    }
    visit(result.tree, 0);
    return options;
  }

  function select(result, option) {
    if (!option?.scopeNodes) {
      // F103 exports carry a confirmed target in the native description. Keep
      // the original graph for independent blocks, including unchanged export.
      if (option && result.blocks.length === 1 && option.keys.length === 1 &&
          root.ino2ubiPlatformDetection?.fromUbi(result,option).board === 'STM32F103') {
        const scopedBasic = result.format === 'legacy', scopedProfessional = result.format === 'professional';
        if (root.ino2ubiNativePackage.recognize(result,option.keys,scopedBasic,scopedProfessional))
          return {result,option:{...option,scopedBasic,scopedProfessional}};
      }
      // An isolated Professional UBI can contain native contact names which
      // cannot be represented as C++ identifiers. Keep the verified graph,
      // as for the same container selected from a UBL catalogue.
      if (option && result.format==='professional' && result.tree?.type==='UserCodeMultiBlockBlockLibraryElement' &&
          result.blocks.length===1 && [...result.blocks[0].inputs,...result.blocks[0].outputs].some(item=>!identifier(item.name)) &&
          root.ino2ubiNativePackage.recognize(result,option.keys,false,true)==='professional')
        return {result,option:{...option,scopedProfessional:true}};
      return { result, option };
    }
    const scoped = root.ino2ubiNativePackage.isolate(result, option);
    const errors = scoped.diagnostics.filter(issue => issue.severity === 'error');
    if (errors.length)
      throw Object.assign(new Error('Выбранный блок или пакет содержит повреждённую либо неподдерживаемую структуру.'), {
        importDetails: errors.map(issue => issue.message + (issue.path ? ' ' + issue.path : ''))
      });
    const active = option.keys.indexOf(option.activeId);
    const { edges } = root.ino2ubiNativePackage.catalogueScopes(result);
    const linkedScope = option.scopeKeys.some(key => edges.get(key).size ||
      [...edges.values()].some(targets => targets.has(key)));
    return { result: scoped, option: { tree: scoped.tree, shared: scoped.tree.shared, package: true,
      activeId: scoped.blocks[active]?.key, keys: scoped.blocks.map(block => block.key),
      linkedScope,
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
        (archive.linkedScope !== undefined && typeof archive.linkedScope !== 'boolean') ||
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
        (archive.structuralCodeProjection !== undefined && typeof archive.structuralCodeProjection !== 'boolean') ||
        (archive.completeInoProjection !== undefined && typeof archive.completeInoProjection !== 'boolean') ||
        (archive.ordinaryProjectionFix !== undefined && typeof archive.ordinaryProjectionFix !== 'boolean') ||
        (archive.nativeUuidProjection !== undefined && typeof archive.nativeUuidProjection !== 'boolean') ||
        (archive.nativeOutputProjection !== undefined && typeof archive.nativeOutputProjection !== 'boolean') ||
        (archive.nativeStringProjection !== undefined && typeof archive.nativeStringProjection !== 'boolean') ||
        (archive.nativeOutputRoundtrip !== undefined && typeof archive.nativeOutputRoundtrip !== 'boolean') ||
        (archive.generationPreviewConfig !== undefined && (!Array.isArray(archive.generationPreviewConfig) ||
          !archive.generationPreviewConfig.every(entry => entry && key(entry.blockKey) && key(entry.parameterKey) &&
            (typeof entry.value === 'string' || typeof entry.value === 'boolean') &&
            Object.keys(entry).every(name => ['blockKey','parameterKey','value'].includes(name))))) ||
        !Array.isArray(archive.blocks) || !archive.blocks.every(block => block && key(block.key) && typeof block.name === 'string') ||
        !Array.isArray(archive.files) || !archive.files.every(file => file && key(file.key) && typeof file.path === 'string') ||
        !Array.isArray(archive.links) || !archive.links.every(link => link && key(link.from) &&
          typeof link.symbol === 'string' && Array.isArray(link.targets) && link.targets.every(key))) {
      throw new Error('Повреждены сохранённые данные импорта UBI/UBL.');
    }
    if (archive.generationPreviewConfig) {
      const blocks = new Set(archive.blocks.map(block => block.key));
      const pairs = archive.generationPreviewConfig.map(entry => entry.blockKey + '/' + entry.parameterKey);
      if (new Set(pairs).size !== pairs.length || archive.generationPreviewConfig.some(entry => !blocks.has(entry.blockKey)))
        throw new Error('Повреждена конфигурация предпросмотра условий генерации.');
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

  function characterLiteral(value) {
    if (typeof value !== 'string' || [...value].length !== 1 || value.codePointAt(0) > 127) return undefined;
    return "'" + value.replace(/['\\\u0000-\u001f\u007f]/g, char =>
      char === "'" || char === '\\' ? '\\' + char : '\\' + char.charCodeAt(0).toString(8).padStart(3,'0')) + "'";
  }

  // The SIXX scalar distinguishes a textual '0' choice from integer code 0.
  function nativeCharInitializer(result, item, info) {
    const form = item.form;
    const choices = [...(form?.choices || []), ...(form?.booleanChoices || [])]
      .filter(choice => choice.isDefault && choice.value === info.default);
    const owner = form?.kind === 'input' ? form : choices.length === 1 ? choices[0] : undefined;
    const node = result.graph.nodes[owner?.key];
    const slot = node?.children.map(key => result.graph.nodes[key]).find(child =>
      child.name === (form.kind === 'input' ? 'defaultValue' : 'value'));
    const stored = slot && result.graph.nodes[slot.target ?? slot.key];
    if (stored?.type === 'String') return characterLiteral(info.default);
    if (/^(?:SmallInteger|LargePositiveInteger|LargeNegativeInteger)$/.test(stored?.type ?? '') &&
        /^[+-]?\d+$/.test(String(info.default))) return String(BigInt(info.default));
    return undefined;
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

  function prepareSymbols(context, inherited, problem, physicalPinProjection = false, nativeOutputProjection = false) {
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
      else if (!(nativeOutputProjection && role === 'output' && item.hasVariable === false) &&
          (item.isNot || item.hasVariable === false || item.code?.some(token => token.kind !== 'text' || token.text?.trim()))) {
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

  function restoreFragments(context, symbols, problem, projection, uuidProjection) {
    const commonNames = new Set();
    const parts = [];
    for (const fragment of context.code.fragments) {
      let source = '';
      let complete = true;
      for (const [index, token] of fragment.tokens.entries()) {
        if (token.isComment || token.isTextConstant) {
          problem('Фрагмент «' + (fragment.codeName || fragment.key) + '» содержит нативные свойства текста или комментария.', true);
        }
        const tag = token.tag;
        if (token.kind === 'text' && token.text !== undefined) { source += token.text; continue; }
        if (projection) {
          const resolved = projection(context, fragment, index, symbols, source);
          if (resolved !== undefined) {
            source = resolved;
            continue;
          }
          complete = false;
          source += '/* нативная ссылка SIXX ' + (tag?.sixxId ?? token.sixxId ?? token.key) + ' */';
          continue;
        }
        if (tag?.kind === 'contact' || tag?.kind === 'parameter') {
          const name = symbols.names.get(tag.target?.key);
          const string = name && uuidProjection?.stringParameters?.get(tag.target?.key);
          if (string && tag.kind === 'parameter') {
            const replacement = nativeStringLiteral(uuidProjection, fragment, index, string.item, string.value);
            if (replacement !== undefined) { source += replacement; continue; }
          }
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
        } else if (uuidProjection && ['instance-uuid','multiblock-uuid'].includes(tag?.kind)) {
          const resolved = uuidProjection.resolve(context, fragment, index, source);
          if (!resolved.reason) {
            if (tag.kind === 'multiblock-uuid') commonNames.add(resolved.name);
            source = resolved.source;
            continue;
          }
          problem('Фрагмент «' + (fragment.codeName || fragment.key) + '», UUID SIXX ' +
            (tag.sixxId ?? token.key) + ': ' + resolved.reason + '.', true);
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
    if (projection) return {parts, commonNames};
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
  // inside preprocessor directives is flattened only for proven macro bindings.
  function standaloneCode(parts, commonNames, context, symbols, uuidProjection) {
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
            (token.kind !== 'text' && !['contact', 'parameter'].includes(token.tag?.kind) &&
              !(uuidProjection && token.tag?.kind === 'instance-uuid' && token.tag.target?.key === context.key)))) return true;
      const marked = fragment.tokens.map(token => token.kind === 'text' ? token.text ?? '' : '__INO2UBI_NATIVE_TAG__').join('');
      if (root.cppDirectives(marked).some(d => d.source.includes('__INO2UBI_NATIVE_TAG__')) &&
          (!uuidProjection || fragment.tokens.some((token,index) =>
            uuidProjection.layouts.get(fragment.key)?.positions.get(index)?.directive &&
            !uuidProjection.directiveSafe(context,fragment,index)))) return true;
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

  // Evaluate only generation-time values represented by the native parameter graph.
  // undefined denotes an unresolved condition, including runtime contact values.
  const generationIntegerLimits = {ByteDataType:[0,255], IntegerDataType:[-2147483648,2147483647],
    LongDataType:[-2147483648,2147483647], UnsignedLongDataType:[0,4294967295]};
  function generationScalar(value, type) {
    if (value === undefined || value === null) return undefined;
    if (type === 'BooleanDataType') return value === true || value === 'true' ? true :
      value === false || value === 'false' ? false : undefined;
    if (['IntegerDataType','ByteDataType','LongDataType','UnsignedLongDataType'].includes(type)) {
      if (!/^[+-]?\d+$/.test(String(value))) return undefined;
      const number = Number(value);
      const limits = generationIntegerLimits[type];
      return Number.isSafeInteger(number) && number >= limits[0] && number <= limits[1] ? number : undefined;
    }
    if (type === 'CharDataType') return typeof value === 'string' && [...value].length === 1 ? value : undefined;
    if (type === 'StringDataType') return typeof value === 'string' ? value : undefined;
    return undefined;
  }

  function previewScalar(value, type, floatLiteral) {
    if (type!=='FloatDataType') return generationScalar(value,type);
    if (!floatLiteral || value==null || String(value).trim()==='') return undefined;
    try {
      const scalar=Number(root.ino2ubiNumberLiterals.normalizeFloat(value,'предпросмотр'));
      return Number.isFinite(Math.fround(scalar)) ? scalar : undefined;
    } catch (_) { return undefined; }
  }

  function generationPreviewValueValid(parameter, value) {
    if (!parameter.editable || (parameter.choices.length && !parameter.choices.some(choice=>String(choice.value)===String(value)))) return false;
    const scalar=previewScalar(value,parameter.type,parameter.floatLiteral);
    return scalar!==undefined && (parameter.type!=='CharDataType' || characterLiteral(value)!==undefined) &&
      (typeof scalar!=='number' || ((parameter.minimumValue===undefined || scalar>=parameter.minimumValue) &&
        (parameter.maximumValue===undefined || scalar<=parameter.maximumValue)));
  }

  function evaluateGeneration(parts, parameter, board) {
    function evaluate(part) {
      let result;
      if (part.kind === 'group') result = evaluateGeneration(part.parts, parameter, board);
      else if (part.kind === 'comparison' && part.tagIsAvalible !== false) {
        const operand = part.operand;
        if (operand?.kind === 'controller') {
          const descriptor = operand.descriptor?.type;
          const target = { 'ESP32ControllerDescriptorCPU class':'ESP32',
            'ESP8266ControllerDescriptorCPU class':'ESP8266' }[descriptor];
          if (target && ['ESP32','ESP8266'].includes(board) && ['==','!='].includes(part.comparison))
            result = part.comparison === '==' ? board === target : board !== target;
        } else if (operand?.kind === 'parameter') {
          const entry = parameter(operand.target?.key);
          const type = part.valueType?.type?.replace(/ class$/, '');
          const integerTypes = ['IntegerDataType','ByteDataType','LongDataType','UnsignedLongDataType'];
          if (entry && (entry.type === type || (integerTypes.includes(entry.type) && integerTypes.includes(type)))) {
            const left = generationScalar(entry.value, entry.type), right = generationScalar(part.value, type);
            if (left !== undefined && right !== undefined) {
              if (part.comparison === '==') result = left === right;
              else if (part.comparison === '!=') result = left !== right;
              else if (typeof left === 'number' && typeof right === 'number') {
                if (part.comparison === '>') result = left > right;
                if (part.comparison === '>=') result = left >= right;
                if (part.comparison === '<=') result = left <= right;
              }
            }
          }
        }
      }
      return result === undefined ? undefined : part.isNot ? !result : result;
    }
    if (!Array.isArray(parts)) return undefined;
    const list = [...parts];
    if (list[0]?.kind === 'link' && list[0].operator === undefined) list.shift();
    if (list.at(-1)?.kind === 'link' && list.at(-1).operator === undefined) list.pop();
    if (!list.length || list.length % 2 === 0) return undefined;
    const links = new Set(list.filter((_, i) => i % 2).map(part => part.kind === 'link' ? part.operator : undefined));
    // Mixed ungrouped operators have no confirmed precedence in the historical format.
    if (links.size > 1 || [...links].some(link => !['and','or'].includes(link))) return undefined;
    const terms = list.filter((_, i) => i % 2 === 0);
    if (terms.some(part => !['comparison','group'].includes(part.kind))) return undefined;
    const values = terms.map(evaluate);
    if (links.has('and') && values.includes(false)) return false;
    if (links.has('or') && values.includes(true)) return true;
    if (values.includes(undefined)) return undefined;
    return links.has('or') ? values.some(Boolean) : values.every(Boolean);
  }

  function generationPreviewAvailable(result, blockKey, completeContext = false) {
    const block = result.blocks.find(item => item.key === blockKey && item.format === 'professional');
    if (!block) return false;
    const parent = professionalContexts(result.tree).get(blockKey) ?? result.tree.shared;
    return (completeContext && block.outputs.some(item=>item.hasVariable===false)) || [parent, block].filter(Boolean).some(context =>
      (completeContext && flatten(context.parameters || []).some(({item})=>item.form)) || context.code.fragments.some(fragment =>
      (fragment.conditionType ?? 'none') !== 'none' || (completeContext &&
        (fragment.scope !== 'instance' || fragment.tokens.some(token => token.tag?.kind?.endsWith('-uuid'))))));
  }

  // Allocate UUID-derived names once for the native container. The same map is
  // used for common code, each instance, all condition variants and both views.
  function nativeOutputFragment(item) {
    return {key:item.key,sixxId:item.sixxId,scope:'instance',hostSection:'output-expression',tokens:item.code || []};
  }

  function nativeStringLiteral(resolver, fragment, index, item, value) {
    if (typeof value !== 'string' || item.form?.kind !== 'input' ||
        item.dataType?.type !== 'StringDataType class') return undefined;
    const layout = resolver.layouts.get(fragment.key);
    const entry = layout?.positions.get(index);
    if (!entry?.lexeme || entry.directive) return undefined;
    const {marker, lexeme} = entry;
    // F() requires a compile-time string literal. Keep the ordinary runtime
    // parameter projection elsewhere, including writable Arduino String uses.
    if (!/\bF\s*\(\s*$/.test(layout.marked.slice(0, lexeme.pos)) ||
        !/^\s*\)/.test(layout.marked.slice(lexeme.pos + lexeme.text.length))) return undefined;
    if (item.isInsertWithoutBrackets === true && lexeme.kind === 'literal' && lexeme.text === '"' + marker + '"')
      return literal(value, 'String').slice(1, -1);
    if (item.isInsertWithoutBrackets === false && !lexeme.kind && lexeme.text === marker)
      return literal(value, 'String');
    return undefined;
  }

  function nativeUuidResolver(result, parent, block, physicalPinProjection, nativeStringProjection = false) {
    const containers = professionalContexts(result.tree);
    const siblings = parent ? result.blocks.filter(item => item.format === 'professional' &&
      (containers.get(item.key) ?? result.tree.shared)?.key === parent.key) : [block];
    const members = [...new Set([...siblings, block].filter(Boolean))];
    const contexts = [parent, ...members].filter(Boolean);
    const used = new Set();
    const uuidNames = new Map(), layouts = new Map();
    const ignore = () => {};
    const empty = {names:new Map(), conditionNames:new Map(), specialArrayProjection:true};
    const inherited = parent ? prepareSymbols(parent,empty,ignore,physicalPinProjection) : empty;
    for (const name of inherited.names.values()) used.add(name);
    for (const sibling of members) {
      const symbols = prepareSymbols(sibling,inherited,ignore,physicalPinProjection);
      for (const name of symbols.names.values()) used.add(name);
      for (const name of symbols.physicalPins.values()) used.add(name);
    }
    function addLayout(fragment, reserveNames) {
      const raw = fragment.tokens.map(token => token.text ?? '').join('');
      if (reserveNames) for (const token of root.cppTokens(raw)) used.add(token.text);
      let prefix = '__I2U_NATIVE_TAG_';
      while (raw.includes(prefix)) prefix += '_';
      let marked = '';
      const positions = new Map();
      for (const [index, token] of fragment.tokens.entries()) {
        if (token.kind === 'text' && token.text !== undefined) marked += token.text;
        else {
          const marker = prefix + index + '__';
          positions.set(index, {position:marked.length, marker});
          marked += marker;
        }
      }
      const lexemes = Array.from(root.cppLexemes(marked));
      const directives = root.cppDirectives(marked);
      for (const entry of positions.values()) {
        entry.lexeme = lexemes.find(token => token.pos <= entry.position && token.pos + token.text.length > entry.position);
        entry.directive = directives.find(directive => directive.position <= entry.position && directive.end > entry.position);
      }
      layouts.set(fragment.key, {marked, positions});
    }
    for (const context of contexts) for (const fragment of context.code.fragments) addLayout(fragment,true);
    function uniqueUuid(owner, kind, base) {
      const key = [owner,kind,base].join('/');
      if (uuidNames.has(key)) return uuidNames.get(key);
      const preferred = base.endsWith('_') ? base.slice(0,-1) : base;
      let name = preferred;
      if (!identifier(name) || used.has(name)) {
        name = 'ubi_uuid_' + owner + '_' + base.replace(/^_+|_+$/g,'');
        while (used.has(name)) name += '_';
      }
      used.add(name);
      uuidNames.set(key,name);
      return name;
    }
    // A directive tag is only portable if it names a macro explicitly declared
    // with the same native UUID owner, rather than an arbitrary preprocessor token.
    const macros = new Set();
    const macroKey = (owner, kind, base) => [owner,kind,base].join('/');
    function identity(context, fragment, index) {
      const tag = fragment.tokens[index].tag;
      const layout = layouts.get(fragment.key), entry = layout?.positions.get(index);
      if (!entry) return {reason:'нет однозначной позиции UUID в исходном фрагменте'};
      const {marked} = layout, {position,marker,lexeme,directive} = entry;
      const base = lexeme?.text.slice(0,-marker.length);
      const owner = tag.kind === 'instance-uuid' ? tag.target?.key : parent?.key;
      if (!lexeme || lexeme.kind || !lexeme.text.endsWith(marker) || !/^[A-Za-z_]\w*$/.test(base ?? '') ||
          /(?:\.|->|::)\s*$/.test(marked.slice(0,position-(base?.length ?? 0))))
        return {reason:'UUID не завершает подтверждённое имя самостоятельного объекта C++'};
      if (owner === undefined || (tag.kind === 'instance-uuid' && (owner !== context.key || fragment.scope !== 'instance')))
        return {reason:'нет однозначного экземпляра или общей области UUID'};
      return {base,owner,kind:tag.kind,directive,lexeme,marker,position,marked};
    }
    for (const context of contexts) for (const fragment of context.code.fragments)
      for (const [index,token] of fragment.tokens.entries()) {
        if (!['instance-uuid','multiblock-uuid'].includes(token.tag?.kind)) continue;
        const candidate = identity(context,fragment,index);
        if (candidate.reason || candidate.directive?.kind !== 'define') continue;
        const macro = root.cppMacroDefinition(candidate.directive.raw);
        if (macro?.name === candidate.lexeme.text)
          macros.add(macroKey(candidate.owner,candidate.kind,candidate.base));
      }
    function binding(context, fragment, index) {
      const candidate = identity(context,fragment,index);
      if (candidate.reason) return candidate;
      const {base,owner,kind,directive,lexeme,position,marked} = candidate;
      if (directive) {
        const declared = macros.has(macroKey(owner,kind,base));
        const macro = directive.kind === 'define' ? root.cppMacroDefinition(directive.raw) : null;
        const isDefinition = macro?.name === lexeme.text;
        const inReplacement = macro && !macro.parameters?.has(lexeme.text) &&
          !/#\s*$/.test(marked.slice(directive.position,lexeme.pos)) &&
          !/^\s*##/.test(marked.slice(position+candidate.marker.length,directive.end));
        if (!declared || !(isDefinition || inReplacement || ['if','ifdef','ifndef','elif','undef'].includes(directive.kind)))
          return {reason:'UUID: неподтверждённое имя макроса в директиве #'+directive.kind};
      }
      return {base,owner,name:uniqueUuid(owner,kind,base)};
    }
    // Preallocate in native order, independent of UI selection and conditions.
    for (const context of contexts) for (const fragment of context.code.fragments)
      for (const [index,token] of fragment.tokens.entries())
        if (['instance-uuid','multiblock-uuid'].includes(token.tag?.kind)) binding(context,fragment,index);
    // Output-only tags are resolved after code UUIDs, so they cannot rename
    // existing declarations or change the projection of old JSON projects.
    for (const context of members) for (const item of context.outputs.filter(item=>item.hasVariable===false)) {
      const fragment = nativeOutputFragment(item);
      addLayout(fragment,false);
      for (const [index,token] of fragment.tokens.entries())
        if (['instance-uuid','multiblock-uuid'].includes(token.tag?.kind)) binding(context,fragment,index);
    }
    const stringParameters = nativeStringProjection ? new Map(contexts.flatMap(context => flatten(context.parameters || [])
      .map(({item}) => [item.key, {item, value:item.form?.defaultValue}]))
      .filter(([, {item}]) => item.dataType?.type === 'StringDataType class' && item.form?.kind === 'input')) : undefined;
    if (stringParameters) {
      const usedStrings = new Set();
      for (const context of contexts) for (const fragment of context.code.fragments)
        for (const [index, token] of fragment.tokens.entries()) {
          const entry = token.tag?.kind === 'parameter' && stringParameters.get(token.tag.target?.key);
          if (entry && nativeStringLiteral({layouts},fragment,index,entry.item,entry.value) !== undefined)
            usedStrings.add(entry.item.key);
        }
      for (const key of stringParameters.keys()) if (!usedStrings.has(key)) stringParameters.delete(key);
    }
    return {layouts, used, stringParameters, directiveSafe(context,fragment,index) {
      return ['instance-uuid','multiblock-uuid'].includes(fragment.tokens[index].tag?.kind) && !binding(context,fragment,index).reason;
    }, resolve(context,fragment,index,source) {
      const resolved = binding(context,fragment,index);
      if (resolved.reason) return resolved;
      if (!source.endsWith(resolved.base)) return {reason:'неоднозначная позиция идентификатора UUID'};
      return {...resolved,source:source.slice(0,-resolved.base.length)+resolved.name};
    }};
  }

  // Materialized parameter snapshots can contain the generator's reserved
  // local names. Release only identifiers proven to be local in a function.
  function releaseGeneratedLocals(source) {
    const tokens = root.cppTokens(source);
    const reserved = new Set(tokens.filter(token=>/^__ino2ubi_(?:numeric|string)_\w+$/.test(token.text)).map(token=>token.text));
    if (!reserved.size) return source;
    const entries = {}, functions = root.parseFunctions(source,entries), safe = new Map();
    for (const fn of [...Object.values(functions),...Object.values(entries)]) {
      const body = source.slice(fn.bodyOpen+1,fn.end-1);
      try {
        const locals = root.cppLocalBindings(body,reserved,new Set(fn.parsed_params.map(item=>item.name)));
        for (const token of root.cppTokens(body)) {
          if (!reserved.has(token.text) || !locals.binding(token.text,token.pos)?.rename ||
              locals.inLambda(token.pos) || locals.isCapture(token.pos)) continue;
          const before = body.slice(0,token.pos).trimEnd();
          if (/(?:\.|->|::)\s*$/.test(before) || root.cppDirectives(body).some(d=>d.position<=token.pos&&token.pos<d.end)) continue;
          if (!safe.has(token.text)) safe.set(token.text,new Set());
          safe.get(token.text).add(fn.bodyOpen+1+token.pos);
        }
      } catch (_) { /* Keep ambiguous identifiers for explicit review. */ }
    }
    const used = new Set(tokens.map(token=>token.text)), replacements = new Map();
    for (const name of reserved) {
      const occurrences = tokens.filter(token=>token.text===name);
      if (!occurrences.every(token=>safe.get(name)?.has(token.pos))) continue;
      let replacement='ubi_local_'+name.replace(/^__ino2ubi_/,'');
      while (used.has(replacement)) replacement+='_';
      used.add(replacement);
      replacements.set(name,replacement);
    }
    for (const token of tokens.reverse()) if(replacements.has(token.text))
      source=source.slice(0,token.pos)+replacements.get(token.text)+source.slice(token.pos+token.text.length);
    return source;
  }

  function globalDeclarationNames(code) {
    return declarationNames(root.parseArduinoCode(code));
  }

  function declarationNames(parsed) {
    const names = new Set([...Object.keys(parsed.variables), ...Object.values(parsed.functions).map(fn=>fn.name),
      ...(parsed.defines || []).map(item=>item.name)]);
    const managed = root.cppManagedDeclarations(parsed);
    for (const record of managed.records.values()) {
      names.add(record.name);
      if (record.object) names.add(record.object);
      if (record.values && !record.scoped) for (const value of record.values) names.add(value);
    }
    for (const object of managed.objects.values()) names.add(object.name);
    for (const declaration of [...(parsed.extra_declarations || []), ...(parsed.static_declarations || [])]) {
      if (managed.records.has(declaration) || managed.objects.has(declaration)) continue;
      const alias = root.cppTypeAlias(declaration);
      if (alias) { names.add(alias.name); continue; }
      const tokens = root.cppTokens(declaration);
      const stop = tokens.findIndex(token=>['=',';','[','('].includes(token.text));
      if (stop > 1 && !['.','->','::'].includes(tokens[stop-2].text)) names.add(tokens[stop-1].text);
    }
    return names;
  }

  // Conservative expression shape check on the existing C++ lexer. Statements,
  // assignments, casts with unknown syntax and unsupported tokens stay native.
  function readExpression(lexemes) {
    const binary = new Set(['+','-','*','/','%','&','|','^','&&','||','==','!=','<','>','<=','>=','<<','>>',',','?',':']);
    const stack = [];
    let operand = true, member = false, ternary = 0;
    for (let index=0; index<lexemes.length; index++) {
      const token=lexemes[index], next=lexemes[index+1];
      let text=token.text;
      if (!token.kind && next && !next.kind && next.pos===token.pos+text.length && binary.has(text+next.text)) {
        text += next.text; index++;
      }
      const name=/^[A-Za-z_]\w*$/.test(text);
      if (token.kind==='literal' || name || /^(?:\d|\.\d)/.test(text)) {
        if (!operand || (member && !name)) return false;
        operand = member = false;
      } else if (token.kind || member) return false;
      else if (text==='(') { stack.push({text,empty:!operand}); operand=true; }
      else if (text==='[' && !operand) { stack.push({text,empty:false}); operand=true; }
      else if (text===')' || text===']') {
        const frame=stack.pop();
        if (frame?.text!==(text===')'?'(': '[') || (operand && !(frame.empty && lexemes[index-1]?.text==='('))) return false;
        operand=false;
      } else if (['.','->','::'].includes(text) && !operand) { operand=member=true; }
      else if (operand && ['+','-','!','~','*','&'].includes(text)) continue;
      else if (!operand && binary.has(text)) {
        if (text==='?') ternary++;
        if (text===':' && --ternary<0) return false;
        operand=true;
      } else return false;
    }
    return !operand && !stack.length && !ternary;
  }

  // A native output without a variable is substituted when a connection reads
  // it. A function-like expression macro models that read without sampling it
  // at setup/loop boundaries or imposing the declared FLProg contact type.
  function outputBindings(block, parent, symbols, uuidProjection, decision, available, possible, ordinary, parameterLiteral, inactiveDeclarations) {
    const bindings = [], diagnostics = [];
    const used = new Set([...uuidProjection.used,...symbols.names.values()]);
    const inputs = new Map(block.inputs.map(item=>[item.key,item]));
    const parameters = new Map([...flatten(parent?.parameters || []),...flatten(block.parameters || [])].map(({item})=>[item.key,item]));
    for (const item of block.outputs.filter(port=>port.hasVariable===false)) {
      const name = symbols.names.get(item.key), fragment = nativeOutputFragment(item);
      if (!name) {
        diagnostics.push('Выход «' + item.name + '» · SIXX ' + (item.sixxId ?? item.key) + ' · тип или идентификатор не восстановлен; выражение сохранено в code.');
        continue;
      }
      let accessor = 'ubi_read_' + name;
      while (used.has(accessor)) accessor += '_';
      used.add(accessor);
      const nativeExpression = fragment.tokens.map(token=>token.text ??
        '⟦' + (token.tag?.kind ?? 'неизвестный тег') + ' SIXX ' + (token.tag?.sixxId ?? token.sixxId ?? token.key) + '⟧').join('');
      const visibility = decision(item);
      const condition = symbols.conditionNames.get(item.condition?.key);
      const conditional = (item.conditionType ?? 'none') !== 'none';
      const deferred = ordinary && conditional && condition && ['true','false'].includes(item.conditionType);
      const known = deferred || visibility === false ? possible : available;
      let expression = '', reason;
      if (item.isInput===true || item.tags?.length) reason = 'выход используется как нативная переменная или имеет противоречивую роль';
      if (!fragment.tokens.length) reason = 'отсутствует выражение code';
      for (const [index,token] of fragment.tokens.entries()) {
        if (reason) break;
        if (token.kind === 'text' && token.text !== undefined && !token.isComment) { expression += token.text; continue; }
        const tag = token.tag;
        if (tag && ['instance-uuid','multiblock-uuid'].includes(tag.kind)) {
          const resolved = uuidProjection.resolve(block,fragment,index,expression);
          if (resolved.reason) reason = resolved.reason;
          else expression = resolved.source;
          continue;
        }
        const target = tag?.kind === 'contact' ? inputs.get(tag.target?.key) : tag?.kind === 'parameter' ? parameters.get(tag.target?.key) : undefined;
        const entry = uuidProjection.layouts.get(fragment.key)?.positions.get(index);
        const identifier = target && symbols.names.get(target.key);
        if (!identifier || !entry?.lexeme || entry.lexeme.kind || entry.lexeme.text !== entry.marker || entry.directive ||
            (tag.kind === 'contact' && target.hasVariable !== true)) reason = 'неподтверждённая ссылка на вход или параметр';
        else if (visibility === true && tag.kind === 'contact' && decision(target) !== true) reason = 'связанный вход скрыт или его видимость не определена';
        else if (visibility === true && tag.kind === 'parameter' && parameterLiteral && parameterLiteral(target.key) === undefined)
          reason = 'значение связанного параметра не определено';
        else expression += identifier;
      }
      expression = expression.trim();
      if (!reason) {
        const lexemes = Array.from(root.cppLexemes(expression));
        for (const [index,token] of lexemes.entries()) {
          const text = token.text;
          if (token.kind && token.kind !== 'literal' || /[\r\n]/.test(text) || [';','{','}','#'].includes(text)) {
            reason = 'неподдерживаемая конструкция в выражении выхода'; break;
          }
          if (token.kind) continue;
          if (/^[A-Za-z_]\w*$/.test(text) && !['.','->','::'].includes(lexemes[index-1]?.text) &&
              !['true','false','HIGH','LOW','nullptr'].includes(text) && !known.has(text)) {
            reason = 'нет подтверждённого объявления «' + text + '» в доступной области' +
              (inactiveDeclarations?.get(text) || ''); break;
          }
        }
        if (!reason && !readExpression(lexemes))
          reason = 'выражение не завершено или содержит неподтверждённую конструкцию';
      }
      if (!reason && visibility === undefined && !deferred) reason = 'условие видимости выхода не определено';
      const status = reason ? 'unresolved' : deferred ? 'conditional' : visibility === false ? 'inactive' : 'active';
      const raw = reason ? nativeExpression : expression;
      const label = textLine(item.label || item.name);
      const line = status === 'active' ? '#define ' + accessor + '() (' + expression.replace(/[\r\n]+/g,' ') + ') // out: ' + label + ' | FLProg: выражение при чтении' :
        '// FLProg: выход ' + name + ' (' + label + '), ' + accessor + '() = (' + raw.replace(/[\r\n]/g,' ') + ') · ' +
          (reason || (status === 'inactive' ? 'неактивен' : 'условие «' + condition + '» ' + item.conditionType));
      if (reason && visibility !== false) diagnostics.push('Выход «' + item.name + '» · SIXX ' + (item.sixxId ?? item.key) + ' · ' + reason);
      bindings.push({key:item.key,sixxId:item.sixxId,name,accessor,expression:reason ? undefined : expression,nativeExpression,
        status,conditionType:item.conditionType ?? 'none',condition,reason,line});
    }
    return {bindings,diagnostics};
  }

  function restoreOutputBindingState(parsed, source, bindings, variables) {
    if (bindings === undefined) return;
    if (!Array.isArray(bindings)) throw new Error('Повреждены данные нативных привязок выходов.');
    if (!bindings.length) return;
    const lines = source.split('\n');
    for (const binding of bindings) {
      if (!binding || !identifier(binding.name) || !identifier(binding.accessor) || typeof binding.line!=='string' ||
          !['active','inactive','conditional','unresolved'].includes(binding.status) || variables[binding.name]?.role!=='output')
        throw new Error('Повреждена нативная привязка выхода.');
      const already = parsed.nativeOutputBindings?.find(item=>item.name===binding.name);
      if (lines.filter(line=>line===binding.line).length !== 1 || (Object.hasOwn(parsed.variables,binding.name) && !already))
        throw new Error('Нативное выражение выхода «' + binding.name + '» изменено или неоднозначно.');
      const position = source.indexOf(binding.line);
      if (binding.status==='active') {
        const definitions = parsed.defines.filter(item=>item.name===binding.accessor);
        if (definitions.length!==(already ? 0 : 1) || !root.cppDirectives(source).some(d=>d.position===position && d.kind==='define'))
          throw new Error('Изменена привязка выхода «' + binding.name + '».');
        parsed.defines = parsed.defines.filter(item=>item.name!==binding.accessor);
      } else if (!Array.from(root.cppLexemes(source)).some(token=>token.pos===position && token.kind==='line'))
        throw new Error('Изменена привязка выхода «' + binding.name + '».');
      parsed.variables[binding.name] = {...variables[binding.name]};
    }
    parsed.nativeOutputBindings = bindings;
  }

  const outputMetadataPrefix = '// INO2UBI_NATIVE_OUTPUTS_V1 ';
  const fullOutputPrefix = '// INO2UBI_FULL_OUTPUT ';

  // Editable copies retain read expressions as ordinary expression macros.
  // Rebuild the binding from the current INO so changing a referenced input
  // into a parameter does not invalidate unrelated native metadata.
  function restoreFullOutputs(parsed, source, tokens) {
    const descriptors = tokens.filter(token=>token.kind==='line' && token.text.startsWith(fullOutputPrefix));
    if (!descriptors.length) return;
    try {
      if (!/^\s*\/\/ INO2UBI_FULL_COPY\s*$/m.test(source) || source.includes(outputMetadataPrefix))
        throw new Error('Неоднозначный режим нативных выходов.');
      const names = new Set(), accessors = new Set(), bindings = [], variables = {};
      const lines = source.split('\n');
      for (const descriptor of descriptors) {
        const {name,accessor,type,alias} = JSON.parse(descriptor.text.slice(fullOutputPrefix.length));
        if (!identifier(name) || !identifier(accessor) || !accessor.startsWith('ubi_read_') || names.has(name) || accessors.has(accessor) ||
            ![...types.values()].includes(type) || typeof alias !== 'string' || Object.hasOwn(parsed.variables,name))
          throw new Error('Неоднозначное описание выхода '+name+'.');
        const begin = '#define '+accessor+'() (';
        const end = ') // out: '+textLine(alias)+' | FLProg: выражение при чтении';
        const matching = lines.filter(line=>line.startsWith(begin) && line.endsWith(end));
        if (matching.length !== 1) throw new Error('Не найдено выражение выхода '+name+'.');
        const line = matching[0], expression = line.slice(begin.length,-end.length);
        if (!readExpression(Array.from(root.cppLexemes(expression)))) throw new Error('Некорректное выражение выхода '+name+'.');
        names.add(name); accessors.add(accessor);
        bindings.push({name,accessor,expression,nativeExpression:expression,status:'active',conditionType:'none',line});
        variables[name] = {role:'output',type,alias,conditionType:'none',default:null,qualifiers:'',position:source.indexOf(line)};
      }
      restoreOutputBindingState(parsed,source,bindings,variables);
      parsed.nativeOutputContactNames = [...names];
    } catch (error) { parsed.nativeOutputBindingErrors = [error.message]; }
  }

  function arrayPlanChecksum(plan) {
    const text=JSON.stringify(plan);
    let hash=2166136261;
    for (let index=0;index<text.length;index++) hash=Math.imul(hash^text.charCodeAt(index),16777619);
    return (hash>>>0).toString(16).padStart(8,'0');
  }

  function outputMetadata(source, bindings, groups, issues = [], arrayPlan) {
    if (!bindings.length && !issues.length && !arrayPlan) return source;
    const variables = new Map(groups.flatMap(group=>[...(group.vars || [])]));
    const names = new Set(bindings.map(binding=>binding.name));
    for (const [name,{info}] of variables) if (info.role==='output') names.add(name);
    for (const binding of bindings) for (const token of root.cppTokens(binding.expression || ''))
      if (variables.has(token.text)) names.add(token.text);
    const contacts = {}, conditions = new Map(groups.flatMap(group=>group.conditions || []).map(condition=>[condition.name,condition]));
    const selected = new Map();
    function addCondition(name) {
      if (!name || selected.has(name)) return;
      const condition = conditions.get(name);
      if (!condition) return;
      selected.set(name,condition);
      function visit(parts) {
        for (const part of parts) {
          if (part?.parameter) names.add(part.parameter);
          if (part?.parts) visit(part.parts);
        }
      }
      visit(condition.parts);
    }
    for (const name of names) {
      const info = variables.get(name)?.info;
      if (!info) continue;
      contacts[name] = {role:info.role,type:info.type,alias:info.alias,conditionType:info.conditionType,condition:info.condition,
        ...(info.role==='parameter' && typeof info.isInsertWithoutBrackets==='boolean' && {isInsertWithoutBrackets:info.isInsertWithoutBrackets})};
      addCondition(info.condition);
    }
    const portablePlan=arrayPlan && {...arrayPlan,source};
    const metadata = {bindings,contacts,conditions:[...selected.values()],issues,
      ...(portablePlan && {arrayPlan:{...portablePlan,checksum:arrayPlanChecksum(portablePlan)}})};
    return source + '\n' + outputMetadataPrefix + JSON.stringify(metadata) + '\n';
  }

  function restorePortableOutputs(parsed, source) {
    const tokens = Array.from(root.cppLexemes(source));
    if (tokens.some(token=>token.kind==='line' && token.text.startsWith(fullOutputPrefix))) {
      restoreFullOutputs(parsed,source,tokens);
      return;
    }
    const lines = tokens.filter(token=>token.kind==='line' && token.text.startsWith(outputMetadataPrefix));
    const errors = [];
    if (!lines.length) return;
    try {
      if (lines.length!==1) throw new Error('Несколько наборов метаданных нативных выходов.');
      if (source.slice(lines[0].pos+lines[0].text.length).trim() ||
          (lines[0].pos && source[lines[0].pos-1]!=='\n')) throw new Error('Метаданные нативных выходов должны завершать INO.');
      const {bindings,contacts,conditions,issues=[],arrayPlan} = JSON.parse(lines[0].text.slice(outputMetadataPrefix.length));
      if (!Array.isArray(bindings) || !contacts || typeof contacts!=='object' || Array.isArray(contacts) || !Array.isArray(conditions) ||
          !Array.isArray(issues) || issues.some(issue=>typeof issue!=='string') || (!bindings.length && !issues.length && !arrayPlan))
        throw new Error('Повреждены метаданные нативных выходов.');
      errors.push(...issues);
      const names = new Set(), accessors = new Set(), conditionNames = new Set(conditions.map(item=>item?.name));
      if (conditionNames.size!==conditions.length || conditions.some(item=>!item || typeof item.name!=='string' || !Array.isArray(item.parts)))
        throw new Error('Неоднозначные условия нативных выходов.');
      const variables = {};
      for (const binding of bindings) {
        const info = contacts[binding?.name];
        if (!info || !identifier(binding.name) || !identifier(binding.accessor) || !binding.accessor.startsWith('ubi_read_') ||
            names.has(binding.name) || accessors.has(binding.accessor) || info.role!=='output' || typeof info.type!=='string' ||
            typeof info.alias!=='string' || binding.conditionType!==info.conditionType || binding.condition!==info.condition)
          throw new Error('Неоднозначная нативная привязка выхода.');
        names.add(binding.name); accessors.add(binding.accessor);
        if (binding.status==='active' && binding.line!== '#define '+binding.accessor+'() ('+binding.expression+') // out: '+textLine(info.alias)+' | FLProg: выражение при чтении')
          throw new Error('Изменено выражение выхода '+binding.name+'.');
        if (binding.status!=='active') {
          const raw = binding.reason ? binding.nativeExpression : binding.expression;
          const suffix = binding.reason || (binding.status==='inactive' ? 'неактивен' : 'условие «'+binding.condition+'» '+binding.conditionType);
          if (typeof raw!=='string' || binding.line!== '// FLProg: выход '+binding.name+' ('+textLine(info.alias)+'), '+
              binding.accessor+'() = ('+raw.replace(/[\r\n]/g,' ')+') · '+suffix)
            throw new Error('Изменено описание выхода '+binding.name+'.');
        }
        variables[binding.name] = {...info,default:null,qualifiers:'',position:source.indexOf(binding.line)};
      }
      for (const [name,info] of Object.entries(contacts)) {
        if (!identifier(name) || !info || !['input','output','parameter'].includes(info.role) || !['none','true','false'].includes(info.conditionType ?? 'none'))
          throw new Error('Неверные данные контакта '+name+'.');
        if (info.conditionType!=='none' && !conditionNames.has(info.condition)) errors.push('Отсутствует условие видимости '+name+'.');
        if (names.has(name)) continue;
        const current = Object.hasOwn(parsed.variables,name) && parsed.variables[name];
        if (!current || current.role!==info.role || current.type!==info.type) errors.push('Отсутствует или изменён связанный контакт/параметр '+name+'.');
        else {
          const declaration = source.slice(current.position).split('\n',1)[0];
          if (current.alias!==info.alias && !declaration.endsWith(marker(info))) errors.push('Изменено отображаемое имя '+name+'.');
          else Object.assign(current,{alias:info.alias,conditionType:info.conditionType,condition:info.condition,
            ...(info.role==='parameter' && typeof info.isInsertWithoutBrackets==='boolean' && {isInsertWithoutBrackets:info.isInsertWithoutBrackets})});
        }
      }
      restoreOutputBindingState(parsed,source,bindings,variables);
      parsed.conditions = conditions;
      parsed.nativeOutputContactNames = Object.keys(contacts);
      if (arrayPlan) restoreArrayPlan(parsed,source,arrayPlan,lines[0].pos);
    } catch (error) { errors.push(error.message); }
    if (errors.length) parsed.nativeOutputBindingErrors = errors;
  }

  function portableOutputErrors(parsed, fresh, source) {
    const errors = [...(fresh.nativeOutputBindingErrors || [])];
    const bindings = fresh.nativeOutputBindings || [];
    if (!bindings.length && !parsed.nativeOutputBindings?.length) {
      if (Array.from(root.cppLexemes(source)).some(token=>token.kind==='line' && (/\| FLProg: выражение при чтении$/.test(token.text) ||
          token.text.startsWith('// FLProg: выход ') && token.text.includes('ubi_read_'))))
        errors.push('Нативные выходы: отсутствуют служебные метаданные. Повторите реконструкцию UBI/UBL.');
      return errors;
    }
    if (!bindings.length || JSON.stringify(bindings)!==JSON.stringify(parsed.nativeOutputBindings))
      return [...errors,'Нативные привязки выходов изменены или отсутствуют. Повторите разбор INO.'];
    const known = declarationNames(fresh);
    const outputNames = new Set(Object.entries(fresh.variables).filter(([,info])=>info.role==='output').map(([name])=>name));
    const sourceTokens = root.cppTokens(source);
    for (const binding of bindings) {
      const info = parsed.variables[binding.name], original = fresh.variables[binding.name];
      const lexemes = Array.from(root.cppLexemes(binding.expression || ''));
      const missing = lexemes.find((token,index)=>!token.kind && /^[A-Za-z_]\w*$/.test(token.text) &&
        !['.','->','::'].includes(lexemes[index-1]?.text) && !['true','false','HIGH','LOW','nullptr'].includes(token.text) &&
        (!known.has(token.text) || outputNames.has(token.text)));
      const mentions = sourceTokens.filter(token=>token.text===binding.accessor);
      const definition = binding.status==='active' ? source.indexOf(binding.line) : -1;
      if (mentions.length!==(binding.status==='active' ? 1 : 0) ||
          mentions.some(token=>token.pos<definition || token.pos>=definition+binding.line.length))
        errors.push('Нативный выход «'+binding.name+'»: служебный макрос используется в C++ вне определения.');
      if (!info || ['role','type','alias','condition','conditionType'].some(field=>info[field]!==original?.[field]) ||
          binding.status==='unresolved' || !readExpression(lexemes) || missing || lexemes.some(token=>token.kind && token.kind!=='literal' || /[\r\n]/.test(token.text)))
        errors.push('Нативный выход «'+binding.name+'»: '+(binding.reason || (missing ? 'нет объявления '+missing.text : 'выражение или настройки не подтверждены'))+'.');
    }
    for (const condition of fresh.conditions || []) if (!parsed.conditions?.some(item=>JSON.stringify(item)===JSON.stringify(condition)))
      errors.push('Изменено или отсутствует условие нативного выхода «'+condition.name+'».');
    for (const name of fresh.nativeOutputContactNames || []) {
      const original=fresh.variables[name], info=parsed.variables[name];
      if (!original || !info || ['role','type','alias','conditionType','condition','isInsertWithoutBrackets'].some(field=>info[field]!==original[field]))
        errors.push('Изменены данные связанного контакта или параметра «'+name+'».');
    }
    return errors;
  }

  function maskPortableOutputMacros(source, parsed) {
    if (!parsed.nativeOutputBindings?.length || !source.includes(outputMetadataPrefix) && !source.includes(fullOutputPrefix)) return source;
    const fresh = root.parseArduinoCode(source);
    if (portableOutputErrors(parsed,fresh,source).length) return source;
    const lines = new Set(fresh.nativeOutputBindings.filter(binding=>binding.status==='active').map(binding=>binding.line));
    return source.split('\n').map(line=>lines.has(line) ? ' '.repeat(line.length) : line).join('\n');
  }

  // A native array extent is a generation-time integral parameter. Preserve
  // the original conditional fragments, including the inactive assignments;
  // flattening just the current array size would leave other choices unsafe.
  function integralConstantParameter(info) {
    return info?.role==='parameter' && ['byte','uint8_t','int','int16_t','uint16_t','long','int32_t','unsigned long','uint32_t'].includes(info.type) &&
      (info.conditionType ?? 'none')==='none';
  }

  function positiveArrayChoices(info) {
    if (!integralConstantParameter(info) ||
        !['radio','select'].includes(info.species) || !Array.isArray(info.choices) || info.choices.length<2 ||
        info.isInsertWithoutBrackets) return false;
    try {
      const values=info.choices.map(choice=>BigInt(root.ino2ubiProfessional.validateParameterDefault('размер массива',{type:info.type,default:choice.value})));
      const value=BigInt(root.ino2ubiProfessional.validateParameterDefault('размер массива',info));
      return values.every(size=>size>0n && size<=0xffffffffn) && values.includes(value);
    } catch (_) { return false; }
  }

  function positiveTemplateValue(info) {
    if (!integralConstantParameter(info) || info.isInsertWithoutBrackets || !['input','radio','select'].includes(info.species) || info.default==null) return false;
    try {
      const value=BigInt(root.ino2ubiProfessional.validateParameterDefault('аргумент шаблона',info));
      return value>0n && (info.species==='input' || info.choices?.some(choice=>
        BigInt(root.ino2ubiProfessional.validateParameterDefault('аргумент шаблона',{...info,default:choice.value}))===value));
    } catch (_) { return false; }
  }

  function nativeArrayPlan(result, block, parent, symbols, inherited, parameters, resolver, parameterLiteral) {
    if (!parent || inherited.vars?.size || result.blocks.length!==1 || result.diagnostics.length || result.dependencies.length ||
        result.relatedDefinitions.length || block.libraries?.length || block.externalLibraryIds?.length || parent.externalLibraries?.length ||
        block.instanceFolders?.length || block.settings.hasEnableInput===true ||
        symbols.conditions.length!==(block.conditions || []).length || parent.conditions?.length) return undefined;
    const interfaces = new Map([...symbols.vars].map(([name,entry])=>[entry.item.key,{name,...entry}]));
    const extents=new Set(), templateParameters=new Set(), fragments=[];
    function portableToken(token,common) {
      if (token.kind==='text' && typeof token.text==='string')
        return {text:token.text,...(token.isComment && {isComment:true}),...(token.isTextConstant && {isTextConstant:true})};
      const tag=token.tag;
      if (!common && tag?.kind==='instance-uuid' && tag.target?.key===block.key) return {kind:'instance-uuid'};
      const linked=interfaces.get(tag?.target?.key);
      if (common || !linked || !['contact','parameter'].includes(tag.kind) ||
          (tag.kind==='parameter') !== (linked.info.role==='parameter') || linked.info.role==='output' && linked.item.hasVariable===false) return undefined;
      return {kind:tag.kind,name:linked.name};
    }
    for (const context of [parent,block]) for (const fragment of context.code.fragments) {
      const common=context===parent;
      if (fragment.scope!==(common?'package':'instance') || fragment.section!==fragment.hostSection || fragment.position!==fragment.hostPosition ||
          fragment.additionalPlacements?.length || fragment.isNotViewInclude ||
          !root.ino2ubiProfessional.codePartPositions(common?'common':'instance',fragment.section).includes(fragment.position) ||
          (common && (fragment.conditionType ?? 'none')!=='none')) return undefined;
      const tokens=[];
      for (const [index,token] of fragment.tokens.entries()) {
        const portable=portableToken(token,common);
        if (!portable) return undefined;
        tokens.push(portable);
        if (portable.kind==='parameter') {
          const linked=interfaces.get(token.tag.target.key);
          const layout=resolver.layouts.get(fragment.key), entry=layout.positions.get(index);
          if (!entry || entry.directive || entry.lexeme?.kind || entry.lexeme?.text!==entry.marker) continue;
          const before=layout.marked.slice(0,entry.position), after=layout.marked.slice(entry.position+entry.marker.length);
          if (/\b(?:uint8_t|int8_t|int16_t|uint16_t|int32_t|uint32_t|byte|char|short|int|long|float|double|bool)\s+[A-Za-z_]\w*\s*\[\s*$/.test(before) && /^\s*\]/.test(after)) {
            if (!positiveArrayChoices(linked.info)) return undefined;
            extents.add(linked.name);
          } else if (fragment.section==='declare' &&
              /(?:^|[;\n])\s*(?:[A-Za-z_]\w*::)*[A-Za-z_]\w*\s*<\s*(?:(?:[A-Za-z_]\w*(?:::\w+)*|\d+)\s*,\s*)*$/.test(before) &&
              /^\s*(?:,\s*(?:[A-Za-z_]\w*(?:::\w+)*|\d+)\s*)*>\s+[A-Za-z_]\w*\s*;/.test(after)) {
            if (!integralConstantParameter(linked.info) || linked.info.isInsertWithoutBrackets) return undefined;
            templateParameters.add(linked.name);
          }
        }
      }
      const conditionType=fragment.conditionType ?? 'none';
      const condition=symbols.conditionNames.get(fragment.condition?.key);
      if (conditionType!=='none' && (!condition || !['true','false'].includes(conditionType) || fragment.conditionIsAvalible===false)) return undefined;
      fragments.push({name:fragment.codeName || 'Фрагмент '+fragment.key,section:fragment.section,position:fragment.position,common,conditionType,condition,tokens});
    }
    if (!extents.size && !templateParameters.size) return undefined;
    const variables={};
    for (const [name,{item,info}] of symbols.vars) {
      if (info.conditionType!=='none' && (!info.condition || item.conditionIsAvalible===false)) return undefined;
      const value=parameters.get(item.key)?.value;
      const initializer=info.role==='parameter' ? parameterLiteral(item.key) : undefined;
      if (info.role==='parameter' && initializer===undefined) return undefined;
      let nativeCharChoices=false;
      if (info.type==='char' && ['radio','select'].includes(info.species)) {
        nativeCharChoices=item.form.choices.every(choice=>{
          const node=result.graph.nodes[choice.key];
          const field=node.children.map(key=>result.graph.nodes[key]).find(child=>child.name==='value');
          return field && result.graph.nodes[field.target??field.key].type==='String' && /^[\x20-\x7e]$/.test(choice.value);
        });
        if (!nativeCharChoices || !/^[\x20-\x7e]$/.test(value)) return undefined;
      }
      variables[name]={...info,...(info.role==='parameter' && {default:initializer}),
        ...(nativeCharChoices && {nativeCharChoices:true})};
    }
    if (![...templateParameters].every(name=>positiveTemplateValue(variables[name]))) return undefined;
    const outputTokens={};
    if (templateParameters.size) for (const {name,item} of interfaces.values()) {
      if (item.hasVariable!==false || !block.outputs.some(output=>output.key===item.key)) continue;
      const tokens=nativeOutputFragment(item).tokens.map(token=>portableToken(token,false));
      if (!tokens.length || tokens.some(token=>!token)) return undefined;
      outputTokens[name]=tokens;
    }
    return {extents:[...extents],variables,conditions:symbols.conditions,fragments,
      ...(templateParameters.size && {templateParameters:[...templateParameters],outputTokens})};
  }

  function restoreArrayPlan(parsed, source, plan, metadataPosition) {
    if (!plan || typeof plan.source!=='string' || source.slice(0,metadataPosition)!==plan.source+'\n' ||
        !Array.isArray(plan.extents) || (plan.templateParameters!==undefined && !Array.isArray(plan.templateParameters)) ||
        (!plan.extents.length && !plan.templateParameters?.length) || !plan.variables || !Array.isArray(plan.conditions) || !Array.isArray(plan.fragments))
      throw new Error('Параметрические массивы: реконструкция изменена или отсутствуют данные условных фрагментов.');
    const {checksum,...contents}=plan;
    if (checksum!==arrayPlanChecksum(contents)) throw new Error('Параметрические массивы: нарушена целостность метаданных.');
    for (const [name,info] of Object.entries(plan.variables)) {
      const current=Object.hasOwn(parsed.variables,name) && parsed.variables[name];
      if (!identifier(name) || !current || !info || current.type!==info.type || current.role!==info.role ||
          (current.alias!==info.alias && !source.slice(current.position).split('\n',1)[0].endsWith(marker(info))))
        throw new Error('Параметрические массивы: изменён интерфейс '+name+'.');
      if (info.role==='parameter' && current.default!==info.default)
        throw new Error('Параметрические массивы: изменено начальное значение '+name+'.');
    }
    if (new Set(plan.extents).size!==plan.extents.length || !plan.extents.every(name=>positiveArrayChoices(plan.variables[name])))
      throw new Error('Параметрические массивы: размер не является подтверждённым положительным целочисленным выбором.');
    if (plan.templateParameters && (new Set(plan.templateParameters).size!==plan.templateParameters.length ||
        !plan.templateParameters.every(name=>positiveTemplateValue(plan.variables[name]))))
      throw new Error('Константные аргументы шаблона: недопустимое значение параметра.');
    for (const [name,info] of Object.entries(plan.variables)) Object.assign(parsed.variables[name],info);
    parsed.conditions=plan.conditions;
    parsed.nativeOutputContactNames=Object.keys(plan.variables);
    parsed.nativeArrayPlan=plan;
  }

  function nativeArrayExtent(parsed, name) {
    const info=parsed.variables[name];
    if (!Array.isArray(parsed.nativeArrayPlan?.extents) || !parsed.nativeArrayPlan.extents.includes(name) || !positiveArrayChoices(info)) return null;
    return info.choices.reduce((smallest,choice)=>{
      const value=BigInt(root.ino2ubiProfessional.validateParameterDefault(name,{type:info.type,default:choice.value}));
      return smallest===null || value<smallest ? value : smallest;
    },null);
  }

  function nativeConstantParameter(parsed,name) {
    return nativeArrayExtent(parsed,name)!==null || Boolean(parsed.nativeArrayPlan?.templateParameters?.includes(name) && positiveTemplateValue(parsed.variables[name]));
  }

  // Read-only INO projection retains the original SIXX graph as the export authority.
  function completeGenerationProjection(result, block, parent, symbols, inherited, parameters, referenced, decision, visibility, physicalPinProjection, nativeOutputProjection, nativeStringProjection, nativeOutputRoundtrip, fullEdit = false) {
    const contexts = [...new Set([parent, block].filter(Boolean))];
    const diagnostics = [], references = [], active = [], inactive = [], unresolved = [];
    const parameterInfos = new Map([...(inherited.vars || []),...symbols.vars].map(([,entry])=>[entry.item.key,entry.info]));
    const uuidProjection = nativeUuidResolver(result,parent,block,physicalPinProjection,nativeStringProjection);
    const {layouts} = uuidProjection;
    const ignore = () => {};
    const review = [], confirmations = [], alternatives = [], frozen = new Map(), stringMarkers = new Map();
    function parameterLiteral(key) {
      const info = parameterInfos.get(key), parameter = parameters.get(key);
      if (!parameter || !info) return undefined;
      const value = parameter.value;
      if (parameter.type === 'CharDataType' && parameter.nativeCharInitializer !== undefined)
        return parameter.nativeCharInitializer;
      if (parameter.type === 'FloatDataType' && parameter.floatLiteral && value !== undefined)
        return String(value);
      if (value === undefined) return undefined;
      if (parameter.type === 'CharDataType') return characterLiteral(value);
      return literal(generationScalar(value,parameter.type),info.type);
    }
    function resolve(context, fragment, index, names, source) {
      const token = fragment.tokens[index], tag = token.tag;
      const {positions} = layouts.get(fragment.key);
      const {marker, lexeme, directive} = positions.get(index);
      const entry = {fragmentKey:fragment.key, fragmentId:fragment.sixxId, tokenIndex:index,
        tagId:tag?.sixxId ?? token.sixxId, kind:tag?.kind ?? 'unknown', targetKey:tag?.target?.key, targetId:tag?.target?.sixxId,
        active:decision(fragment), section:fragment.hostSection};
      references.push(entry);
      function unavailable(reason) { entry.reason = reason; return undefined; }
      if (!tag || !lexeme || (directive && !['instance-uuid','multiblock-uuid'].includes(tag.kind))) return unavailable('неподдерживаемая подстановка в директиве или объекте кода');
      if (tag.kind === 'contact' || tag.kind === 'parameter') {
        const name = names.names.get(tag.target?.key);
        if (!name) return unavailable('нет соответствующего контакта или параметра в выбранной области');
        if (tag.kind === 'parameter' && parameterLiteral(tag.target.key) === undefined)
          return unavailable('нет подтверждённого значения параметра');
        const string = tag.kind === 'parameter' && uuidProjection.stringParameters?.get(tag.target.key);
        if (string) {
          const replacement = nativeStringLiteral(uuidProjection, fragment, index, string.item, parameters.get(tag.target.key)?.value);
          if (replacement !== undefined) {
            entry.identifier = name;
            if (fullEdit) {
              if (!stringMarkers.has(fragment.key)) stringMarkers.set(fragment.key, new Map());
              stringMarkers.get(fragment.key).set(marker, name); return source + marker;
            }
            return source + replacement;
          }
        }
        if (lexeme.kind === 'literal' && lexeme.text === '"' + marker + '"' && tag.kind === 'parameter') {
          const parameter = parameters.get(tag.target.key);
          if (parameter?.type !== 'StringDataType' || typeof parameter.value !== 'string')
            return unavailable('нет подтверждённого значения строкового параметра');
          entry.identifier = name;
          if (fullEdit) {
            if (!stringMarkers.has(fragment.key)) stringMarkers.set(fragment.key, new Map());
            stringMarkers.get(fragment.key).set(marker, name); return source + marker;
          }
          return source + literal(parameter.value,'String').slice(1,-1);
        }
        if (lexeme.kind || lexeme.text !== marker) return unavailable('тег не образует самостоятельный идентификатор C++');
        entry.identifier = name;
        return source + name;
      }
      if (tag.kind === 'instance-uuid' || tag.kind === 'multiblock-uuid') {
        const resolved = uuidProjection.resolve(context,fragment,index,source);
        if (resolved.reason) return unavailable(resolved.reason);
        if (tag.kind === 'multiblock-uuid') { entry.targetKey = resolved.owner; entry.targetId = parent.sixxId; }
        entry.identifier = resolved.name;
        return resolved.source;
      }
      return unavailable('специальный или неизвестный нативный тег');
    }

    const graphSafe = !result.diagnostics.some(issue => issue.severity === 'error');
    const sections = {declare:[],function:[],setup:[],loop:[]};
    const possible = new Set(symbols.names.values());
    const inactiveDeclarations = new Map();
    const seen = new Set();
    const restored = contexts.map(context => {
      const currentSymbols = context === block ? symbols : inherited;
      const {parts} = restoreFragments(context,currentSymbols,ignore,resolve);
      if (fullEdit) for (const part of parts) for (const [marker, name] of stringMarkers.get(part.fragment.key) || []) {
        part.source = part.source.replace(new RegExp('\\bF\\s*\\(\\s*(?:"'+marker+'"|'+marker+')\\s*\\)', 'g'), name + '.c_str()')
          .replaceAll('"'+marker+'"', name + '.c_str()');
        if (part.source.includes(marker)) part.complete = false;
      }
      return {context,currentSymbols,parts};
    });
    const conditionByKey = new Map(contexts.flatMap(context => context.conditions || []).map(condition=>[condition.key,condition]));
    function dependencies(parts) {
      return parts.flatMap(part=>part.parts ? dependencies(part.parts) : part.operand?.kind === 'parameter' ? [part.operand.target?.key] : []);
    }
    function conditionExpression(parts, specialize = false) {
      parts = parts.filter(part=>part.kind !== 'link' || part.operator !== undefined);
      const connectors = new Set(parts.filter((_, index)=>index % 2).map(part=>part.operator));
      if (!parts.length || parts.length % 2 === 0 || connectors.size > 1 || [...connectors].some(op=>!['and','or'].includes(op))) return undefined;
      const terms = [];
      for (const part of parts.filter((_, index)=>!(index % 2))) {
        let term;
        if (part.kind === 'group') term = conditionExpression(part.parts || [],specialize);
        else if (part.kind === 'comparison' && part.operand?.kind === 'parameter' && part.tagIsAvalible !== false &&
            ['==','!=','<','<=','>','>='].includes(part.comparison)) {
          const key = part.operand.target?.key, parameter = parameters.get(key), info = parameterInfos.get(key);
          const valueType = part.valueType?.type?.replace(/ class$/,'');
          const integral = ['IntegerDataType','ByteDataType','LongDataType','UnsignedLongDataType'];
          if (!parameter || !info || (valueType !== parameter.type && !(integral.includes(valueType) && integral.includes(parameter.type)))) return undefined;
          if (specialize && frozen.has(key)) {
            const value = evaluateGeneration([part], key=>parameters.get(key));
            if (value === undefined) return undefined;
            terms.push(value); continue;
          }
          const value = parameter && generationScalar(part.value, parameter.type);
          const rhs = value === undefined ? undefined : parameter.type === 'CharDataType' ? characterLiteral(value) : literal(value, info.type);
          if (rhs !== undefined) term = parameter.symbol + ' ' + part.comparison + ' ' + rhs;
        }
        if (term === undefined) return undefined;
        terms.push(typeof term === 'boolean' ? (part.isNot ? !term : term) : (part.isNot ? '!' : '') + '(' + term + ')');
      }
      const or = connectors.has('or');
      if (terms.includes(or)) return or;
      const dynamic = terms.filter(term=>typeof term !== 'boolean');
      return dynamic.length ? dynamic.join(or ? ' || ' : ' && ') : !or;
    }
    const balanced = source => {
      const stack = [], closing = {')':'(',']':'[','}':'{'};
      for (const token of root.cppTokens(source)) {
        if (['(','[','{'].includes(token.text)) stack.push(token.text);
        else if (Object.hasOwn(closing, token.text) && stack.pop() !== closing[token.text]) return false;
      }
      return !stack.length;
    };
    function runtimeEligible(part) {
      if (!part.complete || part.fragment.scope !== 'instance' || !['setup','loop'].includes(part.fragment.hostSection) ||
          root.cppDirectives(part.source).length || !balanced(part.source) ||
          !conditionExpression(conditionByKey.get(part.fragment.condition?.key)?.parts || [])) return false;
      let declarations;
      try { declarations = globalDeclarationNames(part.source); }
      catch (_) { return false; }
      if (declarations.size && restored.some(({parts})=>parts.some(other=>other!==part &&
          other.fragment.hostSection===part.fragment.hostSection && root.cppTokens(other.source).some(token=>declarations.has(token.text))))) return false;
      return true;
    }
    if (fullEdit) {
      for (const {parts} of restored) for (const part of parts) {
        if ((part.fragment.conditionType ?? 'none') === 'none' || runtimeEligible(part)) continue;
        for (const key of dependencies(conditionByKey.get(part.fragment.condition?.key)?.parts || [])) {
          const parameter = parameters.get(key);
          if (parameter) frozen.set(key, parameter);
        }
      }
    }
    // Preserve a visible annotation only where the existing INO generator
    // can split the corresponding top-level guarded statement. A native
    // condition inserted into a nested control structure remains native.
    const portableKeys = new Set(), nestedKeys = new Set();
    const visiblePorts = [...block.inputs,...block.outputs,...flatten(block.parameters || []).map(entry=>entry.item)]
      .filter(item=>item.conditionType==='true' && item.condition?.key!==undefined);
    const visibleKeys = new Set(visiblePorts.map(item=>item.condition.key));
    for (const {context,parts} of restored) {
      if (!fullEdit || !visibleKeys.size || context!==block) continue;
      for (const section of ['setup','loop']) {
        const ordered=orderedParts(parts.filter(part=>part.fragment.scope==='instance' && part.fragment.hostSection===section));
        if (!ordered.every(part=>part.complete && ((part.fragment.conditionType??'none')==='none' || runtimeEligible(part)))) continue;
        const tokens=ordered.flatMap(part=>(part.fragment.conditionType??'none')==='none'?
          root.cppTokens(part.source).map(token=>token.text):[';']);
        let wrapperDepth=0, wrapper=tokens[0]==='{' && tokens.at(-1)==='}';
        if(wrapper) for(const [index,token] of tokens.entries()){
          if(token==='{')wrapperDepth++;
          else if(token==='}'&&--wrapperDepth===0&&index!==tokens.length-1){wrapper=false;break;}
        }
        let depth=0;
        for(const part of ordered){
          if((part.fragment.conditionType??'none')!=='none'){
            const key=part.fragment.condition?.key;
            if(visibleKeys.has(key)){
              if(depth===(wrapper?1:0))portableKeys.add(key);else nestedKeys.add(key);
            }
          }else for(const token of root.cppTokens(part.source)){
            if(token.text==='{')depth++;
            else if(token.text==='}')depth--;
          }
        }
      }
    }
    for(const key of nestedKeys)portableKeys.delete(key);
    for(const item of visiblePorts){
      const name=symbols.names.get(item.key);
      if(!name || restored.some(({parts})=>parts.some(part=>part.fragment.condition?.key!==item.condition.key &&
          root.cppTokens(part.source).some(token=>token.text===name))))portableKeys.delete(item.condition.key);
    }
    function portableVisible(item) {
      if (!fullEdit || item.conditionType !== 'true' || item.conditionIsAvalible === false || !portableKeys.has(item.condition?.key)) return undefined;
      const condition = conditionByKey.get(item.condition?.key);
      const parts = condition?.parts.filter(part=>part.kind !== 'link' || part.operator !== undefined) || [];
      if (parts.length !== 1) return undefined;
      const part = parts[0], key = part.operand?.target?.key;
      if (part.kind !== 'comparison' || part.operand?.kind !== 'parameter' || part.isNot ||
          frozen.has(key) || !['==','!=','>=','<=','>'].includes(part.comparison)) return undefined;
      const controller = [...(inherited.vars || []),...symbols.vars].find(([,entry])=>entry.item.key===key)?.[1];
      if (!controller || (controller.item.conditionType ?? 'none') !== 'none' ||
          !root.ino2ubiProfessional.conditionOperandOptions(controller.info.type)?.operators.includes(part.comparison)) return undefined;
      const expression = conditionExpression(parts,true);
      return typeof expression === 'string' ? expression.slice(1,-1) : undefined;
    }
    function runtimeGuard(item) {
      if (!fullEdit || item.conditionIsAvalible === false || !['true','false'].includes(item.conditionType)) return undefined;
      const portable = portableVisible(item);
      if (portable) return portable;
      const parts = conditionByKey.get(item.condition?.key)?.parts || [];
      const expression = conditionExpression(parts,true);
      return typeof expression === 'string' && (item.conditionType === 'false' ? '!(' + expression + ')' : expression);
    }
    for (const {currentSymbols,parts} of restored) {
      for (const part of parts.filter(part=>part.complete && ['declare','function'].includes(part.fragment.hostSection))) {
        const fragment=part.fragment;
        const inactiveDeclaration=decision(fragment)===false;
        if (!nativeOutputProjection && !inactiveDeclaration) continue;
        for (const name of globalDeclarationNames(part.source)) {
          if (nativeOutputProjection) possible.add(name);
          if (inactiveDeclaration) {
            const condition=currentSymbols.conditionNames.get(fragment.condition?.key);
            const detail='; фрагмент объявления «'+(fragment.codeName || fragment.key)+'» (SIXX '+
              (fragment.sixxId ?? fragment.key)+') неактивен'+(condition ? ' по условию «'+condition+'»' : '');
            inactiveDeclarations.set(name,(inactiveDeclarations.get(name) || '')+detail);
          }
        }
      }
      for (const scope of ['package','block-common','instance']) for (const section of Object.keys(sections)) {
        for (const part of orderedParts(parts.filter(part => part.fragment.scope === scope && part.fragment.hostSection === section))) {
          const fragment = part.fragment;
          if (seen.has(fragment.key)) continue;
          seen.add(fragment.key);
          const guard = fullEdit && runtimeEligible(part) && runtimeGuard(fragment);
          const value = guard ? true : decision(fragment);
          const conditional = (fragment.conditionType ?? 'none') !== 'none';
          if (value === false) {
            if (conditional) inactive.push(fragment.key);
            if (fullEdit) alternatives.push({fragment,source:part.source});
            continue;
          }
          const reason = !graphSafe ? 'граф SIXX содержит ошибки' : value === undefined ? 'условие не определено' :
            !part.complete ? 'не все нативные ссылки разрешены' :
            fragment.additionalPlacements?.length || fragment.isNotViewInclude || fragment.section !== section ||
            (fragment.position !== fragment.hostPosition && !(section === 'function' && ['start','stop'].includes(fragment.position))) ||
            (scope === 'instance' && (fragment.isCommon || fragment.isMain)) ||
            !root.ino2ubiProfessional.codePartPositions(scope === 'instance' ? 'instance' : 'common',section).includes(fragment.hostPosition) ?
              'особое размещение нативного фрагмента' :
            scope !== 'instance' && ['setup','loop'].includes(section) ? 'порядок выполнения общей секции требует контекста FLProg' :
            section !== 'declare' && root.cppDirectives(part.source).some(d => d.kind === 'include') ? 'подключение библиотеки вне Declare' : undefined;
          if (reason) {
            unresolved.push(fragment.key);
            diagnostics.push((fragment.codeName || 'Фрагмент') + ' · ' + reason + ' · SIXX ' + (fragment.sixxId ?? fragment.key));
            if (fullEdit) alternatives.push({fragment,source:part.source});
            continue;
          }
          if (conditional) active.push(fragment.key);
          sections[section].push(guard ? {...part, source:'if (' + guard + ') {\n' + part.source + '\n}'} : part);
        }
      }
    }
    for (const entry of references.filter(entry => entry.reason && entry.active !== false))
      diagnostics.push('SIXX ' + (entry.fragmentId ?? entry.fragmentKey) + ', тег ' + (entry.tagId ?? entry.tokenIndex) +
        ', объект ' + (entry.targetId ?? entry.targetKey ?? '—') + ' · ' + entry.reason);
    // Declare/start precedes Declare/stop across common and instance scopes.
    // The stable sort retains package, block-common and instance order in each slot.
    sections.declare = orderedParts(sections.declare);

    const arrayPlan = nativeOutputRoundtrip && nativeArrayPlan(result,block,parent,symbols,inherited,parameters,uuidProjection,parameterLiteral);
    if (fullEdit && arrayPlan) for (const name of [...(arrayPlan.extents || []), ...(arrayPlan.templateParameters || [])]) {
      const parameter = [...parameters.values()].find(item=>item.symbol===name);
      if (parameter) frozen.set(parameter.key, parameter);
    }
    const declarations = [], declarationIndex = new Map(), projectedLabels = new Map(), parameterSettings = {};
    const contactLabels = new Set();
    for (const group of [inherited,symbols]) for (const [name,{item,info}] of group.vars || []) {
      if (!fullEdit && nativeOutputProjection && info.role==='output' && item.hasVariable===false) continue;
      const value = parameterLiteral(item.key);
      if (info.role === 'parameter' && value === undefined)
        diagnostics.push('Не определено начальное значение параметра «' + item.name + '» · SIXX ' + (item.sixxId ?? item.key));
      let annotation = info;
      if (fullEdit && ['input','output'].includes(info.role)) {
        const label = info.alias || name;
        if (contactLabels.has(label)) {
          let unique = label + ' (' + name + ')';
          while (contactLabels.has(unique)) unique += '_';
          annotation = {...info,alias:unique};
          confirmations.push('Контакт ' + name + ': повторяющаяся подпись «' + label + '» уточнена как «' + unique + '».');
        }
        contactLabels.add(annotation.alias || name);
      }
      declarationIndex.set(name,declarations.length);
      projectedLabels.set(name,annotation.alias ?? name);
      if (fullEdit && info.role==='parameter') {
        const settings = {};
        for (const field of ['species','minimumValue','maximumValue','choices','checkboxText','descriptionFormat'])
          if (info[field] !== undefined && info[field] !== null) settings[field]=info[field];
        if (info.type==='char' && settings.choices) settings.choices=settings.choices.map(choice=>{
          const nativeChoice = [...(item.form?.choices || []),...(item.form?.booleanChoices || [])].find(entry=>entry.value===choice.value && entry.text===choice.label);
          const field = result.graph.nodes[nativeChoice?.key]?.children.map(key=>result.graph.nodes[key]).find(node=>node.name==='value');
          const stored = field && result.graph.nodes[field.target??field.key];
          return {...choice,value:stored?.type==='String' ? characterLiteral(choice.value) ?? choice.value : choice.value};
        });
        if (info.type==='char') { delete settings.minimumValue; delete settings.maximumValue; }
        const options = root.ino2ubiProfessional.parameterEditorOptions({...info,...settings});
        if (!options.forms[settings.species]) settings.species=settings.choices ? 'radio' : options.boolean ? 'checkbox' : 'input';
        if (settings.choices && settings.choices.length > 10 && settings.species==='radio' && options.forms.select) settings.species='select';
        parameterSettings[name]=settings;
      }
      declarations.push((!fullEdit && (arrayPlan?.extents?.includes(name) || arrayPlan?.templateParameters?.includes(name)) ? 'const ' : '') + info.type + ' ' + name + (value === undefined ? '' : ' = ' + value) + ';' + marker(annotation) + (portableVisible(item) ? ' | visible: '+portableVisible(item) : ''));
    }
    const body = part => part.source;
    // Recognize native UUID definitions in the same projected global region.
    // Unsupported declarations are left in their original graph, not guessed.
    while (true) {
      const keys = new Set(Object.values(sections).flat().map(part=>part.fragment.key));
      const watched = new Set(references.filter(entry => keys.has(entry.fragmentKey) && entry.identifier &&
        entry.kind.endsWith('-uuid')).map(entry=>entry.identifier));
      if (!watched.size) break;
      const candidate = [sections.declare.map(body).join('\n'), sections.function.map(body).join('\n'),
        'void setup(){\n'+sections.setup.map(body).join('\n')+'\n}', 'void loop(){\n'+sections.loop.map(body).join('\n')+'\n}'].join('\n');
      const declared = globalDeclarationNames(candidate);
      const missing = new Set([...watched].filter(name=>!declared.has(name)));
      const entries = {};
      const functions = root.parseFunctions(candidate,entries);
      const localUses = new Map();
      for (const fn of [...Object.values(functions),...Object.values(entries)]) {
        try {
          const scope = root.cppLocalBindings(fn.body,missing,new Set(fn.parsed_params.map(p=>p.name).filter(Boolean)),
            'body',name=>declared.has(name) || [...symbols.names.values()].includes(name));
          for (const token of root.cppTokens(fn.body)) if (missing.has(token.text) && scope.binding(token.text,token.pos))
            localUses.set(token.text,(localUses.get(token.text)||0)+1);
        } catch (_) { /* Ambiguous local bindings remain unresolved. */ }
      }
      const tokens = root.cppTokens(candidate);
      for (const name of missing) if (localUses.get(name) === tokens.filter(token=>token.text===name).length) missing.delete(name);
      if (!missing.size) break;
      const reported = new Set();
      for (const entry of references.filter(entry => keys.has(entry.fragmentKey) && missing.has(entry.identifier))) {
        entry.reason = 'нет подтверждённого объявления UUID «'+entry.identifier+'» в активной области'+
          (inactiveDeclarations.get(entry.identifier) || '');
        const key=entry.fragmentKey+'/'+entry.identifier;
        if (!reported.has(key)) {
          reported.add(key);
          diagnostics.push('SIXX ' + (entry.fragmentId ?? entry.fragmentKey) + ', тег ' + (entry.tagId ?? entry.tokenIndex) + ' · ' + entry.reason);
        }
      }
      for (const section of Object.keys(sections)) sections[section] = sections[section].filter(part => {
        if (!references.some(entry => entry.fragmentKey === part.fragment.key && missing.has(entry.identifier))) return true;
        unresolved.push(part.fragment.key);
        if (fullEdit) alternatives.push({fragment:part.fragment,source:part.source});
        const index = active.indexOf(part.fragment.key);
        if (index >= 0) active.splice(index,1);
        return false;
      });
    }

    // Only deduplicate adjacent, identical top-level literal include directives.
    // Other declarations and functions keep their native object identity/order.
    const {prefix, remainder:declare} = splitLeadingDirectives(sections.declare.map(body).join('\n'));
    const projected = Object.values(sections).flat().map(part=>part.fragment.key);
    const links = root.ino2ubiNativePackage.professionalDependencies(result).filter(link=>link.from===block.key);
    for (const link of links) diagnostics.push('Внешний вызов ' + link.symbol + '() · определения ' + link.targets.map(key=>{
      const target = result.blocks.find(item=>item.key===key);
      return (target?.name || 'блок') + ' (SIXX ' + (target?.sixxId ?? key) + ')';
    }).join(', ') + ' · выберите соответствующий связанный блок в FLProg.');
    const output = nativeOutputProjection ? outputBindings(block,parent,symbols,uuidProjection,
      item=>graphSafe ? runtimeGuard(item) ? true : decision(item) : undefined,
      globalDeclarationNames([prefix,...declarations,declare,...sections.function.map(body)].join('\n')),possible,false,parameterLiteral,inactiveDeclarations) :
      {bindings:[],diagnostics:[]};
    diagnostics.push(...output.diagnostics);
    const outputLines = [], outputAssignments = [];
    if (fullEdit) for (const binding of output.bindings) {
      const item = block.outputs.find(item=>item.key===binding.key), guard = runtimeGuard(item);
      if (binding.expression && binding.status === 'active') {
        if ((item.conditionType ?? 'none') === 'none' && !guard && !root.cppTokens(binding.expression).some(token=>
            [...symbols.vars].some(([name,{info}])=>name===token.text && info.role==='output'))) {
          const alias = projectedLabels.get(binding.name), type = parameterInfos.get(binding.key)?.type;
          declarations[declarationIndex.get(binding.name)] = '';
          outputLines.push('#define '+binding.accessor+'() ('+binding.expression+') // out: '+textLine(alias)+' | FLProg: выражение при чтении',
            fullOutputPrefix+JSON.stringify({name:binding.name,accessor:binding.accessor,type,alias}));
          continue;
        }
        const assignment = binding.name + ' = (' + binding.expression + ');';
        outputAssignments.push(guard ? 'if (' + guard + ') { ' + assignment + ' }' : assignment);
        confirmations.push('Выход ' + binding.name + ': выражение при чтении заменено вычислением в конце loop; проверьте момент обновления.');
      } else {
        outputLines.push('// Сохранённое выражение: ' + binding.line.replace(/^\/\/\s*/,''));
        if (binding.status !== 'inactive') review.push('Выход ' + binding.name + ': ' + (binding.reason || 'нужно восстановить выражение'));
      }
    }
    function visibleBody(section) {
      const text = sections[section].map(body).join('\n');
      if (!fullEdit || !visibility.some(item => {
        const port = [...block.inputs,...block.outputs,...flatten(block.parameters || []).map(entry=>entry.item)].find(entry=>entry.key===item.key);
        return port && portableVisible(port);
      })) return text;
      const tokens = root.cppTokens(text);
      if (tokens[0]?.text !== '{' || tokens.at(-1)?.text !== '}') return text;
      let depth = 0;
      for (const [index, token] of tokens.entries()) {
        if (token.text === '{') depth++;
        else if (token.text === '}' && --depth === 0 && index !== tokens.length-1) return text;
      }
      return text.slice(0,tokens[0].pos)+text.slice(tokens[0].pos+1,tokens.at(-1).pos)+text.slice(tokens.at(-1).pos+1);
    }
    let source = normalizeCode(['// Реконструкция INO по выбранным нативным условиям FLProg', prefix, ...declarations, declare,
      ...sections.function.map(body), ...(fullEdit ? outputLines : output.bindings.map(binding=>binding.line)),
      'void setup() {\n' + visibleBody('setup') + '\n}',
      'void loop() {\n' + visibleBody('loop') + (outputAssignments.length ? '\n' + outputAssignments.join('\n') : '') + '\n}', ''].filter(Boolean).join('\n'),ignore);
    const stack = [], closing = {')':'(',']':'[','}':'{'};
    for (const token of root.cppLexemes(source)) {
      if (token.kind) continue;
      if (['(','[','{'].includes(token.text)) stack.push(token.text);
      else if (Object.hasOwn(closing,token.text) && stack.pop() !== closing[token.text]) { stack.push('invalid'); break; }
    }
    if (stack.length) {
      diagnostics.push('Выбранные фрагменты образуют незавершённую секцию C++. Используйте нативный просмотр.');
      unresolved.push(...projected.filter(key=>!unresolved.includes(key)));
      active.length = projected.length = 0;
      for (const binding of output.bindings.filter(item=>item.status==='active')) {
        binding.status = 'unresolved';
        binding.reason = 'привязка сохранена, но выбранная секция C++ не завершена';
        diagnostics.push('Выход «' + binding.name + '» · SIXX ' + (binding.sixxId ?? binding.key) + ' · ' + binding.reason);
      }
      if (!fullEdit) source = '// Реконструкция неполная: см. нативный код и технические подробности.\n';
    }
    if (!fullEdit && nativeOutputRoundtrip && !stack.length) source = outputMetadata(source,output.bindings,[inherited,symbols],output.diagnostics,
      unresolved.length || output.diagnostics.length ? undefined : arrayPlan);
    if (fullEdit) {
      // Keep every excluded native fragment as editable reference text. The
      // selected static configuration is recorded against its parameters.
      for (const part of alternatives) source += '\n// Вариант SIXX ' + (part.fragment.sixxId ?? part.fragment.key) + '\n' +
        part.source.split('\n').map(line=>'// ' + line.replace(/\\$/, '\\ ')).join('\n') + '\n';
      if (arrayPlan) {
        const constants = new Set([...(arrayPlan.extents || []), ...(arrayPlan.templateParameters || [])]);
        const replacements = [];
        const tokens = root.cppTokens(source);
        for (const [index,token] of tokens.entries()) if (constants.has(token.text) &&
          ((tokens[index-1]?.text === '[' && tokens[index+1]?.text === ']') ||
           (['<',','].includes(tokens[index-1]?.text) && tokens[index+1]?.text === '>'))) {
          const parameter = [...parameters.values()].find(item=>item.symbol===token.text);
          const value = parameterLiteral(parameter.key);
          if (value !== undefined) replacements.push({pos:token.pos,name:token.text,value});
        }
        for (const replacement of replacements.reverse()) source = source.slice(0,replacement.pos) + replacement.value + source.slice(replacement.pos+replacement.name.length);
      }
      for (const parameter of frozen.values()) {
        const defaultValue = parameterLiteral(parameter.key);
        const locations = restored.flatMap(({parts})=>parts.filter(part=>
          dependencies(conditionByKey.get(part.fragment.condition?.key)?.parts || []).includes(parameter.key) ||
          root.cppTokens(part.source).some(token=>token.text===parameter.symbol)))
          .slice(0,6).map(part=>part.fragment.hostSection + ' SIXX ' + (part.fragment.sixxId ?? part.fragment.key) + ': ' + textLine(part.source).slice(0,110));
        if (defaultValue !== undefined) source += '\n// INO2UBI_FIXED ' + JSON.stringify({name:parameter.symbol,type:parameterInfos.get(parameter.key)?.type,default:defaultValue,locations}) + '\n';
      }
      const remainingVisibility = visibility.filter(item => {
        const port = [...block.inputs,...block.outputs,...flatten(block.parameters || []).map(entry=>entry.item)].find(entry=>entry.key===item.key);
        return !port || !portableVisible(port);
      });
      if (remainingVisibility.length) source += '\n// Условные контакты в копии доступны постоянно. Их исходные условия видимости:\n' +
        remainingVisibility.map(item => {
          const port = [...block.inputs,...block.outputs,...flatten(block.parameters || []).map(entry=>entry.item)].find(entry=>entry.key===item.key);
          return '// ' + textLine(item.name) + ' · ' + (port && runtimeGuard(port) || (item.active === true ? 'выбран' : item.active === false ? 'скрыт в выбранной конфигурации' : 'условие требует проверки'));
        }).join('\n') + '\n';
      source = '// INO2UBI_FULL_COPY\n' + releaseGeneratedLocals(source);
      for (const warning of [...new Set([...review, ...diagnostics])]) source += '\n// INO2UBI_REVIEW: ' + textLine(warning) + '\n';
      for (const warning of [...new Set(confirmations)]) source += '\n// INO2UBI_CONFIRM: ' + textLine(warning) + '\n';
    }
    return {source, parameters:[...parameters.values()], active, inactive,
      unresolved, diagnostics, visibility, references, projected, links, outputBindings:output.bindings,...(fullEdit && {parameterSettings})};
  }

  function generationPreview(result, blockKey, workspace, configuration = {}, board, physicalPinProjection = true, completeContext = false, nativeUuidProjection = false, nativeOutputProjection = false, nativeStringProjection = false, nativeOutputRoundtrip = workspace.source.includes(outputMetadataPrefix), fullEdit = false) {
    const block = result.blocks.find(item => item.key === blockKey && item.format === 'professional');
    if (!block) return null;
    const parent = professionalContexts(result.tree).get(blockKey) ?? result.tree.shared;
    const contexts = [...new Set([parent, block].filter(Boolean))];
    const conditions = new Map(contexts.flatMap(context => context.conditions || []).map(item => [item.key, item]));
    const fragments = [...new Map(contexts.flatMap(context => context.code.fragments)
      .filter(fragment => (fragment.conditionType ?? 'none') !== 'none').map(fragment => [fragment.key, fragment])).values()];
    if (!fragments.length && !completeContext && !nativeOutputProjection && !contexts.some(context=>flatten(context.parameters || []).some(({item})=>item.form))) return null;
    const ignore = () => {};
    const empty = { names:new Map(), conditionNames:new Map(), specialArrayProjection:true };
    const inherited = parent ? prepareSymbols(parent, empty, ignore, physicalPinProjection) : empty;
    const symbols = prepareSymbols(block, inherited, ignore, physicalPinProjection);
    const referenced = new Set();
    function visit(parts) {
      for (const part of parts || []) {
        if (part.operand?.kind === 'parameter') referenced.add(part.operand.target?.key);
        if (part.parts) visit(part.parts);
      }
    }
    for (const condition of conditions.values()) visit(condition.parts);
    const stringResolver = nativeStringProjection && nativeUuidResolver(result,parent,block,physicalPinProjection,true);
    if (stringResolver) for (const key of stringResolver.stringParameters.keys()) referenced.add(key);
    const parameters = new Map();
    for (const group of [inherited, symbols]) for (const [name, {item, info}] of group.vars || []) {
      if (info.role !== 'parameter' || (!completeContext && !referenced.has(item.key) && info.type !== 'char' && group!==symbols)) continue;
      const current = group === symbols ? workspace.state.variables[name] : undefined;
      let value = completeContext ? info.default : current?.default ?? info.default;
      if (!completeContext && info.type === 'String' && current?.default !== undefined) {
        if (nativeStringProjection && current.default === literal(info.default, info.type)) value = info.default;
        else try { value = JSON.parse(current.default); } catch (_) { value = undefined; }
      }
      const choices = info.choices || (info.type === 'bool' ? [{value:true,label:'true'},{value:false,label:'false'}] : []);
      const type = item.dataType?.type?.replace(/ class$/, '');
      const forms = [item.form?.choices, item.form?.booleanChoices].filter(list => list?.some(choice => choice.isDefault || choice.text));
      const signature = list => JSON.stringify(list.map(choice => [choice.value, choice.text, choice.isDefault]));
      const ambiguous = !item.form || (['radio','select'].includes(item.form.kind) &&
        (forms[0]?.filter(choice => choice.isDefault).length !== 1 || forms.some(list => signature(list) !== signature(forms[0]))));
      if (ambiguous || (!completeContext && group === symbols && !current)) value = undefined;
      const floatLiteral=type==='FloatDataType' && !referenced.has(item.key);
      const typeLimits=generationIntegerLimits[type] || [];
      const minimum=previewScalar(info.minimumValue,type,floatLiteral) ?? typeLimits[0];
      const maximum=previewScalar(info.maximumValue,type,floatLiteral) ?? typeLimits[1];
      const supported=Object.hasOwn(generationIntegerLimits,type) || ['BooleanDataType','CharDataType','StringDataType'].includes(type) || floatLiteral;
      const knownBounds=(info.minimumValue==null || previewScalar(info.minimumValue,type,floatLiteral)!==undefined) &&
        (info.maximumValue==null || previewScalar(info.maximumValue,type,floatLiteral)!==undefined);
      const editable=!ambiguous && supported && knownBounds && (completeContext || referenced.has(item.key) || Boolean(current));
      const entry={key:item.key,name:item.name,symbol:name,value,choices,type,formKnown:!ambiguous,editable,floatLiteral,
        minimumValue:minimum,maximumValue:maximum,displayValue:value};
      const overridden = editable && Object.hasOwn(configuration, item.key);
      if (overridden) {
        const override = configuration[item.key];
        if (generationPreviewValueValid(entry,override)) value = floatLiteral ? root.ino2ubiNumberLiterals.normalizeFloat(override,'предпросмотр') : override;
        else value = undefined;
      }
      const scalar = previewScalar(value, type,floatLiteral);
      if (scalar === undefined || (typeof scalar === 'number' &&
          (minimum !== undefined && scalar < minimum || maximum !== undefined && scalar > maximum))) value = undefined;
      const originalChar = type === 'CharDataType' && !ambiguous && !overridden &&
        (completeContext || !current || current.default === info.default) ? nativeCharInitializer(result,item,info) : undefined;
      parameters.set(item.key, {...entry,value,displayValue:overridden ? value : entry.displayValue,
        nativeCharInitializer:originalChar, ...(stringResolver?.stringParameters?.has(item.key) && {nativeStringLiteral:true}) });
    }
    function decision(item) {
      if ((item.conditionType ?? 'none') === 'none') return true;
      const condition = conditions.get(item.condition?.key);
      const value = condition ? evaluateGeneration(condition.parts, key => parameters.get(key), board) : undefined;
      return item.conditionIsAvalible === false || value === undefined || !['true','false'].includes(item.conditionType) ?
        undefined : value === (item.conditionType === 'true');
    }
    const visibility = contexts.flatMap(context => [...(context.inputs || []), ...(context.outputs || []),
      ...flatten(context.parameters || []).map(entry => entry.item)]).filter(item => (item.conditionType ?? 'none') !== 'none')
      .map(item => ({key:item.key, name:item.label || item.name, active:decision(item)}));
    if (completeContext) return completeGenerationProjection(result, block, parent, symbols, inherited, parameters, referenced, decision, visibility, physicalPinProjection,nativeOutputProjection,nativeStringProjection,nativeOutputRoundtrip,fullEdit);
    const diagnostics = [], edits = [], active = [], inactive = [], unresolved = [];
    const source = workspace.source;
    const graphSafe = !result.diagnostics.some(issue => issue.severity === 'error' &&
      !root.ino2ubiNativePackage.nativeWarning(result, issue));
    const commentPositions = new Set(Array.from(root.cppLexemes(source)).filter(token => token.kind === 'line').map(token => token.pos));
    const uuidProjection = nativeUuidProjection ? nativeUuidResolver(result,parent,block,physicalPinProjection,nativeStringProjection) : undefined;
    if (uuidProjection?.stringParameters) for (const [key, entry] of uuidProjection.stringParameters)
      entry.value = parameters.get(key)?.value;
    const restored = new Map(restoreFragments(block, symbols, ignore, undefined, uuidProjection).parts.map(part => [part.fragment.key, part]));
    const originalStrings = stringResolver ? new Map(restoreFragments(block, symbols, ignore, undefined, stringResolver)
      .parts.map(part => [part.fragment.key, part])) : undefined;
    for (const fragment of fragments) {
      const value = decision(fragment);
      const matches = workspace.state.codeParts?.filter(part => part.nativeKey === fragment.key) || [];
      const part = matches.length === 1 ? matches[0] : undefined;
      const name = fragment.codeName || 'Фрагмент UBI ' + fragment.key;
      const label = [name, symbols.binding(fragment).condition || 'Нативное условие UBI', fragment.conditionType]
        .join(' · ').replace(/[\r\n]/g, ' ');
      const marker = '// FLProg · ' + label + ' · см. «Код и условия»';
      const position = source.indexOf(marker);
      const unique = position >= 0 && commentPositions.has(position) && source.indexOf(marker, position + marker.length) < 0 &&
        (position === 0 || source[position - 1] === '\n') && ['\n',undefined].includes(source[position + marker.length]);
      const safe = graphSafe && value !== undefined && part && unique && (value === false ||
        (restored.get(fragment.key)?.complete && !fragment.additionalPlacements?.length && !fragment.isNotViewInclude &&
          !fragment.isCommon && !fragment.isMain && fragment.scope === 'instance' &&
          fragment.section === fragment.hostSection && fragment.position === fragment.hostPosition &&
          root.ino2ubiProfessional.codePartPositions('instance', fragment.hostSection).includes(fragment.hostPosition) &&
          !root.cppDirectives(part.source).some(d => d.kind === 'include')));
      if (!safe) {
        unresolved.push(fragment.key);
        diagnostics.push(name + ' · ' + (!graphSafe ? 'граф SIXX содержит ошибки' : value === undefined ?
          'условие не определено' : 'нет безопасной позиции или тегов для реконструкции') +
          ' · SIXX ' + (fragment.sixxId ?? fragment.key));
        continue;
      }
      (value ? active : inactive).push(fragment.key);
      const projected = restored.get(fragment.key);
      // Only reproject an untouched fragment; edited text must remain authoritative.
      const original = originalStrings?.get(fragment.key);
      edits.push({start:position,end:position + marker.length,text:value ?
        (original?.source === part.source ? projected.source : part.source) : ''});
    }
    // Update only unique reconstructed declarations for the chosen preview values.
    for (const entry of parameters.values()) {
      const variable = workspace.state.variables[entry.symbol];
      if (!graphSafe || !variable || (entry.value === undefined && entry.nativeCharInitializer === undefined)) continue;
      const prefix = variable.type + ' ' + entry.symbol + ' = ';
      const lines = source.split('\n').filter(line => line.startsWith(prefix) && line.includes('; // par:'));
      if (lines.length !== 1) continue;
      const [line] = lines;
      const start = source.indexOf(line);
      const tokens = Array.from(root.cppLexemes(line));
      const semicolon = tokens.find(token => !token.kind && token.text === ';');
      const comment = tokens.find(token => token.kind === 'line' && token.text.startsWith('// par:'));
      if (!semicolon || !comment || !commentPositions.has(start + comment.pos) ||
          line.slice(semicolon.pos + 1, comment.pos).trim()) continue;
      const end = start + semicolon.pos;
      const scalar = previewScalar(entry.value, entry.type,entry.floatLiteral);
      const value = entry.type === 'CharDataType' ? entry.nativeCharInitializer ?? characterLiteral(scalar) :
        entry.floatLiteral && scalar!==undefined ? String(entry.value) : literal(scalar, variable.type);
      if (value === undefined) continue;
      edits.push({start:start + prefix.length,end,text:value});
    }
    let text = source;
    for (const edit of edits.sort((a,b) => b.start - a.start)) text = text.slice(0,edit.start) + edit.text + text.slice(edit.end);
    let projectedOutputs = [];
    if (nativeOutputProjection && uuidProjection && workspace.state.nativeOutputBindings?.length) {
      const available = globalDeclarationNames(text), possible = new Set([...available,...symbols.names.values()]);
      for (const part of restored.values()) if (part.complete && ['declare','function'].includes(part.fragment.hostSection))
        for (const name of globalDeclarationNames(part.source)) possible.add(name);
      const output = outputBindings(block,parent,symbols,uuidProjection,decision,available,possible,false);
      diagnostics.push(...output.diagnostics);
      const lines = text.split('\n');
      for (const binding of output.bindings) {
        const original = workspace.state.nativeOutputBindings.find(item=>item.key===binding.key);
        if (original && lines.filter(line=>line===original.line).length===1) {
          lines[lines.indexOf(original.line)] = binding.line;
          projectedOutputs.push(binding);
        } else {
          const reason = 'неоднозначная позиция исходной привязки выхода';
          diagnostics.push('Выход «' + binding.name + '» · SIXX ' + (binding.sixxId ?? binding.key) + ' · ' + reason);
          projectedOutputs.push({...binding,status:'unresolved',reason});
        }
      }
      text = lines.join('\n');
    }
    // Never present an unbalanced selection as executable INO.
    const stack = [], closing = {')':'(',']':'[','}':'{'};
    let balanced = true;
    for (const token of root.cppLexemes(text)) {
      if (token.kind) continue;
      if (['(','[','{'].includes(token.text)) stack.push(token.text);
      else if (Object.hasOwn(closing,token.text) && stack.pop() !== closing[token.text]) { balanced = false; break; }
    }
    if (!balanced || stack.length) {
      diagnostics.push('Выбранные фрагменты образуют незавершённую секцию C++. Исходная реконструкция сохранена.');
      unresolved.push(...active, ...inactive);
      active.length = inactive.length = 0;
      text = source;
      projectedOutputs = workspace.state.nativeOutputBindings || [];
    }
    const hint = '// Условия генерации не вычислены. Условные фрагменты сохранены отдельно.';
    if (source.split('\n', 4).includes(hint) && text.split('\n', 4).includes(hint))
      text = text.replace(hint, '// Предпросмотр условий генерации FLProg для выбранных параметров.');
    if (nativeOutputRoundtrip && projectedOutputs.length && balanced && !stack.length) {
      text = text.split('\n').filter(line=>!line.startsWith(outputMetadataPrefix)).join('\n');
      text = outputMetadata(text,projectedOutputs,[inherited,symbols]);
    }
    return {source:text, parameters:[...parameters.values()],
      active, inactive, unresolved, diagnostics, visibility, outputBindings:projectedOutputs};
  }

  function structuralInstanceParts(parts, symbols, problem, source, codeParts, mainFragments, context, uuidProjection) {
    const sections = ['declare', 'function', 'setup', 'loop'];
    const eligible = ({ fragment, complete, source: text }) =>
      complete && !fragment.additionalPlacements?.length && !fragment.isCommon && !fragment.isMain &&
      !fragment.isNotViewInclude && (fragment.conditionType ?? 'none') === 'none' &&
      fragment.hostSection === fragment.section &&
      (fragment.hostPosition === fragment.position ||
        (fragment.hostSection === 'function' && ['start', 'stop'].includes(fragment.position))) &&
      root.ino2ubiProfessional.codePartPositions('instance', fragment.hostSection).includes(fragment.hostPosition) &&
      (!root.cppDirectives(text).some(d => d.kind === 'include') ||
        (fragment.hostSection === 'declare' && includesOnly(text))) &&
      (!root.cppDirectives(fragment.tokens.map(token => token.kind === 'text' ? token.text ?? '' : '__INO2UBI_NATIVE_TAG__').join(''))
        .some(d => d.source.includes('__INO2UBI_NATIVE_TAG__')) ||
        uuidProjection && !fragment.tokens.some((token,index) =>
          uuidProjection.layouts.get(fragment.key)?.positions.get(index)?.directive &&
          !uuidProjection.directiveSafe(context,fragment,index)));
    function balanced(text) {
      const stack = [];
      const close = { ')':'(', ']':'[', '}':'{' };
      for (const { text: token, kind } of root.cppLexemes(text)) {
        if (kind) continue;
        if (['(', '[', '{'].includes(token)) stack.push(token);
        else if (Object.hasOwn(close, token) && stack.pop() !== close[token]) return false;
      }
      return stack.length === 0;
    }
    for (const section of sections) {
      const ordered = orderedParts(parts.filter(({ fragment }) =>
        fragment.scope === 'instance' && fragment.hostSection === section));
      const canProject = balanced(ordered.filter(eligible).map(part => part.source).join('\n'));
      const destination = source[section === 'function' ? 'declare' : section];
      for (const part of ordered) {
        const { fragment, source: text, complete } = part;
        const position = fragment.hostPosition;
        const name = fragment.codeName || 'Фрагмент UBI ' + fragment.key;
        const includes = root.cppDirectives(text).some(d => d.kind === 'include');
        const prefix = section === 'declare' && !destination.length && includesOnly(text);
        if (canProject && eligible(part) && (!includes || prefix)) {
          if (prefix) source.prefix.push(text);
          else destination.push(['setup','loop'].includes(section) && position === 'stop' &&
            name === (section === 'setup' ? 'Инициализация' : 'Основной цикл') ?
            /^\{\n([\s\S]*)\n\}\n$/.exec(text)?.[1] ?? text : text);
          mainFragments.push(fragment.key);
          continue;
        }
        const binding = symbols.binding(fragment);
        const conditionType = fragment.conditionType ?? 'none';
        const condition = binding.condition || (conditionType !== 'none' ? 'Нативное условие UBI' : undefined);
        if (text.trim()) codeParts.push({ name, section, position, scope:'instance', source:text,
          conditionType, ...(condition && { condition }), nativeKey:fragment.key,
          nativeReadOnly: !complete || Boolean(fragment.additionalPlacements?.length) ||
            symbols.opaqueConditions.has(fragment.condition?.key) || (conditionType !== 'none' && !binding.condition) ||
            Boolean(symbols.specialArrayProjection) });
        if (text.trim()) {
          const label = [name, conditionType !== 'none' ? condition : '', conditionType !== 'none' ? conditionType : ''].filter(Boolean)
            .join(' · ').replace(/[\r\n]/g, ' ');
          destination.push('// FLProg · ' + label + ' · см. «Код и условия»');
        }
      }
      if (!canProject) problem('Секция ' + section + ' содержит взаимосвязанные фрагменты. Код сохранён отдельно в исходном порядке.');
    }
  }

  function professionalCode(context, symbols, problem, nested = false, standalone = false, structural = false, uuidProjection, completeInoProjection = false) {
    const { parts, commonNames } = restoreFragments(context, symbols, problem, undefined, uuidProjection);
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
      // Literal common includes are already represented in the prefix.
      const commonIncludes = new Set(ordinaryCommonIncludes(undefined, context).map(normal));
      const portable = completeInoProjection ? parts.filter(({ fragment, complete, source: text }) =>
        !(complete && fragment.scope === 'block-common' && fragment.hostSection === 'declare' &&
          fragment.hostPosition === 'start' && !fragment.isMain && commonIncludes.has(text))) : parts;
      const full = standaloneCode(portable, commonNames, context, symbols, completeInoProjection && uuidProjection);
      if (full) return full;
      problem('Полная реконструкция INO недоступна: нативные условия, теги или расположение фрагментов требуют отдельного представления.');
    }
    const dynamicInclude = structural && !nested && parts.some(({ fragment }) =>
      root.cppDirectives(fragment.tokens.map(token => token.kind === 'text' ? token.text ?? '' : '__INO2UBI_NATIVE_TAG__').join(''))
        .some(d => d.kind === 'include' && d.source.includes('__INO2UBI_NATIVE_TAG__')));
    if (structural && !nested && !dynamicInclude) {
      for (const section of ['declare', 'setup', 'loop']) source[section] = [];
      const commonParts = codeParts.filter(part => part.scope !== 'instance');
      codeParts.splice(0, codeParts.length, ...commonParts);
      mainFragments.length = 0;
      structuralInstanceParts(parts, symbols, problem, source, codeParts, mainFragments, context, uuidProjection);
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

  function nativeLayout(result, blockId, packageScope, { original = false, blockKey, fragmentEdits = [], nativeUuidProjection = false } = {}) {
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
    const uuidProjection = nativeUuidProjection ? nativeUuidResolver(result,packageScope ? context : parent,packageScope ? undefined : block,true) : undefined;
    for (const { fragment, source } of orderedParts(restoreFragments(context, symbols, ignore, undefined, uuidProjection).parts)) {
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

  function literalIncludeHeader(directive) {
    return /^#\s*include\s*(<[^>\r\n]+>|"[^"\r\n]+")\s*$/.exec(directive.source.trim())?.[1];
  }

  function splitLeadingDirectives(source) {
    let end = 0;
    const includes = new Set(), duplicates = [];
    for (const directive of root.cppDirectives(source)) {
      if (root.maskComments(source.slice(end,directive.position)).trim() || directive.depth ||
          !['include','define','undef','pragma'].includes(directive.kind)) break;
      const header = literalIncludeHeader(directive);
      if (!header) includes.clear();
      else if (includes.has(header)) duplicates.push(directive);
      else includes.add(header);
      end = directive.end;
    }
    let prefix = source.slice(0,end);
    for (const duplicate of duplicates.reverse()) prefix = prefix.slice(0,duplicate.position) + prefix.slice(duplicate.end);
    return {prefix, remainder:source.slice(end)};
  }

  // Only unconditional, literal includes at the beginning of each common
  // Declare/start scope belong in the editable block's prefix. The common
  // native fragments themselves stay in their existing metadata/model.
  function ordinaryCommonIncludes(parent, block) {
    const result = [];
    for (const [context, scope] of [[parent,'package'],[block,'block-common']]) {
      const fragments = (context?.code.fragments || []).filter(fragment => fragment.scope === scope &&
        fragment.hostSection === 'declare' && fragment.hostPosition === 'start');
      for (const fragment of fragments) {
        if (fragment.section !== 'declare' || fragment.position !== 'start' || fragment.additionalPlacements?.length ||
            fragment.isNotViewInclude || fragment.tokens.some(token => token.kind !== 'text' || token.text === undefined ||
              token.isComment)) break;
        const text = fragment.tokens.map(token => token.text).join('');
        if (!root.maskNonCode(text).trim()) continue;
        if (!includesOnly(text) || !root.cppDirectives(text).every(d => !d.depth && literalIncludeHeader(d))) break;
        if ((fragment.conditionType ?? 'none') === 'none') result.push(text);
      }
    }
    return result;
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
    const standaloneCandidate = nativeExport === 'professional' &&
      result.blocks.length === 1 && blocks.length === 1 && !nestedProjection && !result.diagnostics.length &&
      !result.dependencies.length;
    const completeInoProjection = option.completeInoProjection !== false && blocks.some(block => block.format === 'professional');
    const ordinaryStandalone = completeInoProjection && nativeExport === false &&
      blocks.length === 1 && blocks[0].format === 'professional' &&
      !result.diagnostics.length && !result.dependencies.length && !nestedProjection;
    const standaloneProjection = standaloneCandidate && option.standaloneCodeProjection !== false;
    const structuralProjection = nativeExport === 'professional' &&
      (option.structuralCodeProjection ?? (option.nestedProjection !== false &&
        (!standaloneCandidate || option.standaloneCodeProjection !== false)));
    const ordinaryProjectionFix = blocks.some(block => block.format === 'professional') && option.ordinaryProjectionFix !== false;
    const nativeUuidProjection = blocks.some(block => block.format === 'professional') && option.nativeUuidProjection !== false;
    const nativeStringProjection = nativeUuidProjection && option.nativeStringProjection !== false;
    const nativeOutputProjection = nativeUuidProjection && option.nativeOutputProjection !== false &&
      blocks.some(block => block.format==='professional' && block.outputs.some(item=>item.hasVariable===false));
    const nativeOutputRoundtrip = nativeOutputProjection && option.nativeOutputRoundtrip !== false;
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
    const uuidResolvers = new Map();
    function uuidFor(parent, block) {
      if (!nativeUuidProjection || block?.format === 'legacy') return undefined;
      const key = (parent ?? block).key;
      if (!uuidResolvers.has(key)) uuidResolvers.set(key,nativeUuidResolver(result,parent,block,physicalPinProjection,nativeStringProjection));
      return uuidResolvers.get(key);
    }
    const shared = emptyState();
    let sharedNames = [];
    if (option.shared) {
      const rendered = professionalCode(option.shared, sharedSymbols, problem, false, false, false, uuidFor(option.shared));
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
      const symbols = prepareSymbols(block, parentSymbols, report, physicalPinProjection, nativeOutputProjection);
      const legacy = block.format === 'legacy';
      const nested = nestedProjection && block.instanceFolders?.length > 0;
      const parent = context ?? option.shared;
      const flattenStandalone = (standaloneProjection || ordinaryStandalone) && !nested &&
        !(parent?.code.fragments.length || parent?.parameters.length || parent?.conditions.length);
      const uuidProjection = uuidFor(parent,block);
      const projectionProblems = [];
      const rendered = legacy ? legacyCode(block, symbols, report) :
        professionalCode(block, symbols, (message, hold) => {
          if (hold) projectionProblems.push(message);
          report(message, hold);
        }, nested, flattenStandalone, structuralProjection, uuidProjection, completeInoProjection);
      if (rendered.standalone && standaloneCandidate) standaloneCodeProjection = true;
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
      const expressionOutputs = nativeOutputProjection && !legacy ? [...symbols.vars].filter(([, {item, info}])=>
        info.role==='output' && item.hasVariable===false) : [];
      const outputNames = new Set(expressionOutputs.map(([name])=>name));
      const declarations = [...symbols.vars].filter(([name])=>!outputNames.has(name)).map(([name, { item, info }]) => {
        const char = ordinaryProjectionFix && !legacy && info.role === 'parameter' && info.type === 'char';
        const init = char ? nativeCharInitializer(result,item,info) : literal(info.default, info.type);
        if (char && info.default !== undefined && init === undefined)
          report('Не удалось однозначно восстановить символьный литерал параметра «' + item.name + '».', true);
        return info.type + ' ' + name + (init === undefined ? '' : ' = ' + init) + ';' + marker(info);
      });
      const hint = (nested || structuralProjection) && rendered.codeParts.length ?
        ['// Остальные нативные фрагменты и их условия доступны на вкладке «Код и условия».'] : [];
      if (structuralProjection && !nested && rendered.codeParts.some(part => part.conditionType !== 'none'))
        hint.push('// Условия генерации не вычислены. Условные фрагменты сохранены отдельно.');
      if (nested && rendered.incomplete)
        hint.push('// Реконструкция неполная. Для сохранения всей логики используйте нативный экспорт.');
      let prefix = rendered.prefix;
      if (ordinaryProjectionFix && !legacy) {
        const common = ordinaryCommonIncludes(context ?? option.shared, block);
        if (common.length) {
          const merged = splitLeadingDirectives([...common,...prefix].join('\n'));
          prefix = [merged.prefix + merged.remainder];
        }
      }
      let output = {bindings:[],diagnostics:[]};
      if (expressionOutputs.length || nativeOutputRoundtrip && block.outputs.some(item=>item.hasVariable===false)) {
        const available = globalDeclarationNames([...prefix,...declarations,...rendered.declare].join('\n'));
        const possible = new Set([...available,...symbols.names.values()]);
        const common = parent ? restoreFragments(parent,parentSymbols,()=>{},undefined,uuidProjection).parts : [];
        for (const text of [...rendered.codeParts.filter(part=>['declare','function'].includes(part.section)).map(part=>part.source),
          ...common.filter(part=>part.complete && ['declare','function'].includes(part.fragment.hostSection)).map(part=>part.source),
          rendered.common.declare || '',rendered.common.function || ''])
          for (const name of globalDeclarationNames(text)) possible.add(name);
        output = outputBindings(block,parent,symbols,uuidProjection,item=>(item.conditionType ?? 'none')==='none' ? true : undefined,
          available,possible,true);
        for (const message of output.diagnostics) report(message,true);
        if (!nativeExport) report('Выходы по выражению требуют нативного экспорта Professional.',true);
      }
      if (completeInoProjection && !legacy) {
        const reasons = [...projectionProblems];
        const commonIncludes = ordinaryCommonIncludes(parent, block).map(normal);
        for (const part of rendered.codeParts)
          if (!(part.section === 'declare' && part.position === 'start' && part.scope === 'common' &&
                commonIncludes.includes(part.source)))
            reasons.push('Фрагмент «' + textLine(part.name) + '» (' + part.section + '/' + part.position +
              (part.conditionType !== 'none' ? ', условие генерации' : '') + ') сохранён отдельно.');
        if (Object.entries(rendered.common).some(([key, value]) => key !== 'symbols' && value?.trim()))
          reasons.push('Общий код блока сохранён отдельно, его размещение зависит от экземпляров FLProg.');
        if (parent?.code.fragments.some(fragment => {
          const text = fragment.tokens.map(token => token.text ?? '').join('');
          return !commonIncludes.includes(normal(text)) &&
            (text.trim() || fragment.tokens.some(token => token.kind !== 'text'));
        })) reasons.push('Общий код контейнера сохранён отдельно.');
        if (parent?.parameters.length || parent?.conditions.length)
          reasons.push('Параметры или условия общего контейнера требуют нативного контекста.');
        if (symbols.conditions.length || [...symbols.vars.values()].some(({item}) => (item.conditionType ?? 'none') !== 'none'))
          reasons.push('Условия генерации или видимости контактов и параметров требуют нативного контекста.');
        if (rendered.incomplete && !projectionProblems.length) reasons.push('Один или несколько нативных тегов не удалось безопасно разрешить.');
        if (result.dependencies.some(link => link.from === block.key))
          reasons.push('Блок зависит от других блоков библиотеки.');
        for (const reason of new Set(reasons)) {
          hint.push('// INO2UBI_RECONSTRUCTION_INCOMPLETE: ' + textLine(reason));
          report('Реконструкция INO неполная: ' + reason);
        }
      }
      let source = normalizeCode(['// Реконструкция из UBI/UBL', ...hint, ...prefix, ...declarations, ...rendered.declare,
        ...output.bindings.map(binding=>binding.line),
        'void setup() {\n' + rendered.setup.join('\n') + '\n}',
        'void loop() {\n' + (unwrapGate ? gate[1] : loop) + '\n}', ''].join('\n'), report);
      if (nativeOutputRoundtrip) source = outputMetadata(source,output.bindings,[parentSymbols,symbols],output.diagnostics);
      const state = root.parseArduinoCode(source);
      restoreOutputBindingState(state,source,output.bindings,Object.fromEntries(expressionOutputs.map(([name,{info}])=>[name,{
        default:null,qualifiers:'',choices:null,description:'',...info,position:source.indexOf(output.bindings.find(binding=>binding.name===name)?.line ?? '')
      }])));
      for (const [name, { item, info }] of symbols.vars) {
        if (!Object.hasOwn(state.variables, name) || state.variables[name].role !== info.role) {
          report('Редактор не распознал объявление «' + name + '».', true);
          continue;
        }
        Object.assign(state.variables[name], info);
        if (info.type === 'String' && info.default !== undefined) state.variables[name].default = uuidProjection?.stringParameters?.has(item.key) ? literal(info.default, info.type) : '"' + info.default + '"';
      }
      Object.assign(state, { conditions: symbols.conditions, codeParts: rendered.codeParts,
        commonCode: rendered.common, autoCommonCode: false, importLabel: block.label, importEnableContact: unwrapGate });
      if (nested || (rendered.standalone && standaloneCandidate) || structuralProjection) state.nativeMainFragments = rendered.mainFragments;
      return [block.key, { source, parsedSource: source, state, name: block.name || title(block),
        description: block.description?.text ?? '', en, multiple: block.settings.allowMultipleInstances === true, core }];
    }));
    const archive = { format: 'ubi-import-v1', filename, original: encode(result.source.bytes),
      ...(option.scopedBasic && { scopedBasic: true }), ...(option.scopedProfessional && { scopedProfessional: true }),
      ...(option.linkedScope && { linkedScope: true }),
      ...(nestedProjection && { nestedProjection: true }),
      ...(standaloneCodeProjection && { standaloneCodeProjection: true }),
      ...(structuralProjection && { structuralCodeProjection: true }),
      ...(ordinaryProjectionFix && { ordinaryProjectionFix: true }),
      ...(completeInoProjection && { completeInoProjection: true }),
      ...(nativeUuidProjection && { nativeUuidProjection: true }),
      ...(nativeOutputProjection && { nativeOutputProjection: true }),
      ...(nativeOutputRoundtrip && { nativeOutputRoundtrip: true }),
      ...(nativeStringProjection && { nativeStringProjection: true }),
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
  function originalNames(result, blockKey, packageScope = false, physicalPinProjection = false, nativeKeys = false) {
    const empty = { names: new Map(), conditionNames: new Map() };
    const ignore = () => {};
    const shared = result.tree.shared;
    const sharedSymbols = shared ? prepareSymbols(shared, empty, ignore, physicalPinProjection) : empty;
    if (packageScope) return new Map([...(sharedSymbols.vars || [])].map(([key, {item}]) => [key, item.name]));
    const block = result.blocks.find(block => block.key === blockKey);
    if (!block) return new Map();
    const parent = professionalContexts(result.tree).get(block.key);
    const inherited = parent && parent !== shared ? prepareSymbols(parent, empty, ignore, physicalPinProjection) : sharedSymbols;
    return new Map([...prepareSymbols(block, inherited, ignore, physicalPinProjection).vars].map(([key, {item}]) => [key, nativeKeys ? item.key : item.name]));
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

  function reconstructionIssues(source) {
    return [...String(source || '').matchAll(/^\s*\/\/ INO2UBI_RECONSTRUCTION_INCOMPLETE: ([^\r\n]+)/gm)].map(match => match[1]);
  }
  root.ino2ubiReverseProject = { releaseGeneratedLocals, reconstructionIssues, originalNames, nativeTypes: () => new Map(types), generationPreviewAvailable, generationPreview, generationPreviewValueValid, evaluateGeneration, physicalPins, specialArrays, choices, select, project, nativeLayout, validateArchive, decode, legacyExportLimits, archiveLibraries, restoreStandaloneLibraryArchive, restoreOutputBindingState, restorePortableOutputs, portableOutputErrors, maskPortableOutputMacros, nativeArrayExtent, nativeConstantParameter };
})(window);
