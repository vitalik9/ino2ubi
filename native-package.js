/* Patch imported native XML. New blocks still use the Professional generator. */
(function (root) {
  'use strict';

  const reverse = root.ino2ubiReverseProject;
  const cache = new WeakMap();
  const attr = (node, name) => node.getAttribute('sixx.' + name);
  const set = (node, name, value) => node.setAttribute('sixx.' + name, value);
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  function sameData(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    if (Array.isArray(a) || Array.isArray(b))
      return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => sameData(item, b[i]));
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every(key => sameData(a[key], b[key]));
  }
  const fail = reason => { throw Object.assign(new Error('Экспорт UBL недоступен. ' + reason), { exportRestriction: true }); };

  function legacyParameterTypes(native, blockId, profile) {
    const block = native?.result.blocks.find(item => item.key === blockId);
    if (block?.format !== 'legacy' || profile?.id !== 'esp8266-arduino-3.1.2') return;
    // ESP8266 Arduino Core 3.1.2, ESP8266WiFiType.h.
    const types = new Set(['WiFiEventStationModeGotIP', 'WiFiEventStationModeDisconnected']);
    if (!block.includes.some(include => include.header === 'AsyncMqttClient.h')) return types;
    const rules = [
      ['MessageProperties.hpp', 'AsyncMqttClientMessageProperties', /^\s*struct\s+AsyncMqttClientMessageProperties\s*\{/m],
      ['DisconnectReasons.hpp', 'AsyncMqttClientDisconnectReason', /^\s*enum\s+class\s+AsyncMqttClientDisconnectReason\s*:\s*int8_t\s*\{/m]
    ];
    function visit(file, directory) {
      if (file.entries) {
        for (const child of file.entries) visit(child, directory + file.name + '/');
      } else if (file.bytes && directory === 'async-mqtt-client/src/AsyncMqttClient/') {
        const rule = rules.find(([name]) => name === file.name + file.extension);
        if (rule && rule[2].test(root.maskNonCode(new TextDecoder().decode(file.bytes)))) types.add(rule[1]);
      }
    }
    for (const library of block.libraries) if (library.directory) visit(library.directory, '');
    return types;
  }

  function attachments(result) {
    const files = [];
    function visit(node, prefix) {
      if (!node) return;
      const path = prefix + node.name + (node.extension || '');
      if (node.entries) node.entries.forEach(child => visit(child, path + '/'));
      else if (node.bytes) files.push({ key: node.contents.key, path, hex: result.graph.nodes[node.contents.key].text });
    }
    for (const block of result.blocks) for (const library of block.libraries || []) visit(library.directory, '');
    return files;
  }

  function blockKeys(node) {
    return node.block === undefined ? (node.items || []).flatMap(blockKeys) : [node.block];
  }

  function containers(node) {
    return node.shared ? [node] : (node.items || []).flatMap(containers);
  }

  const standardFields = new Map([
    ['UserCodeMultiBlockBlockLibraryElement', new Set(['mainBlock'])],
    ['UserCodeMultiBlock', new Set(('id mainParametrs codeData blockInstancesLibrary commonParametrsLibrary ' +
      'commonExtLibsLibrary conditionsLibrary isAsStandart editorPositionStore templates isReadOnly').split(' '))],
    ['UserCodeMultiBlockBlockInstance', new Set(('id name label commonCodeData codeData commonParametrsLibrary ' +
      'instanceParametrsLibrary inputsLibrary outputsLibrary commonConditionsLibrary instanceConditionsLibrary ' +
      'userDataParametrsView isUseItOnce info oldId nodeId extLibsIDs isReadOnly').split(' '))]
  ]);

  function hasNativeExtension(result) {
    const nodes = result.graph.nodes;
    return nodes.some(node => {
      const fields = standardFields.get(node.type);
      return fields && node.children.some(key => {
        const name = nodes[key].name;
        return !fields.has(name) && !root.ino2ubiPlatformDetection?.isProfileField(name);
      });
    });
  }

  // A physical pin is a native resource, not a scalar C++ parameter.
  const physicalPinType = 'UserCodeMultiBlockPhysicalPinParametr';
  const physicalPinTag = 'UserCodeMultiBlockUseInCodePhysicalPinParametrTag';
  function physicalPinWarning(result, issue) {
    if (result.format !== 'professional' || !['UserCodeMultiBlockBlockLibraryElement','BlocksLibraryGroup'].includes(result.tree?.type) ||
        issue.severity !== 'warning' || issue.code !== 'UNSUPPORTED_CONSTRUCT') return false;
    const nodes = result.graph.nodes, node = nodes[issue.key];
    if (node?.type === physicalPinType) return true;
    if (node?.type !== physicalPinTag) return false;
    const objects = node.children.map(key => nodes[key]).filter(child => child.name === 'object');
    return objects.length === 1 && nodes[objects[0].target ?? objects[0].key]?.type === physicalPinType;
  }
  function physicalPinArchive(result) {
    return result.diagnostics.some(issue => physicalPinWarning(result, issue));
  }
  function arrayWarning(result, issue) {
    if (issue.severity !== 'warning' || issue.code !== 'NATIVE_ARRAY_READ_ONLY') return false;
    const node = result.graph.nodes[issue.key];
    if (node?.type === 'UserCodeMultiBlockArrayParametr') return true;
    if (node?.type !== 'UserCodeMultiBlockUseInCodeArrayParametrTag') return false;
    const object = node.children.map(key => result.graph.nodes[key]).find(child => child.name === 'object');
    return object && result.graph.nodes[object.target ?? object.key]?.type === 'UserCodeMultiBlockArrayParametr';
  }
  function specialArrayArchive(result) {
    return result.diagnostics.some(issue => arrayWarning(result, issue));
  }
  // A temporary tag has no external object reference. Verify every occurrence
  // belongs to exactly one instance and the complete original container.
  function temporaryArchive(result) {
    const diagnostics=result.diagnostics.filter(issue=>issue.code==='NATIVE_TEMPORARY_READ_ONLY');
    if (!diagnostics.length || result.format!=='professional' ||
        result.tree?.type!=='UserCodeMultiBlockBlockLibraryElement' ||
        result.diagnostics.some(issue=>issue.severity==='error')) return false;
    const owners=new Map(), logicalTags=new Map();
    for (const block of result.blocks) for (const fragment of block.code.fragments) for (const token of fragment.tokens) {
      const tag=token.tag;
      if (tag?.kind!=='temporary') continue;
      if (fragment.scope!=='instance' || (owners.has(tag.key) && owners.get(tag.key)!==block.key)) return false;
      const identity=block.key+'/'+tag.logicalId?.value;
      if (logicalTags.has(identity) && logicalTags.get(identity)!==tag.key) return false;
      logicalTags.set(identity,tag.key);
      owners.set(tag.key,block.key);
    }
    const keys=new Set(diagnostics.map(issue=>issue.key));
    return owners.size===keys.size && [...keys].every(key=>owners.has(key)) &&
      result.graph.nodes.filter(node=>node.type==='UserCodeMultiBlockUseInCodeTemporaryVariablesTag').every(node=>owners.has(node.key));
  }

  function nativeWarning(result, issue) {
    return issue.severity !== 'error' &&
      (issue.code === 'UNSUPPORTED_XML_ELEMENT' || physicalPinWarning(result, issue) || arrayWarning(result, issue) ||
        issue.code==='NATIVE_TEMPORARY_READ_ONLY' && temporaryArchive(result));
  }

  function protectedProfessional(result) {
    return result.format === 'professional' && (result.tree?.type === 'BlocksLibraryGroup' ||
      physicalPinArchive(result) || specialArrayArchive(result) || temporaryArchive(result) || result.conditionFolders.length > 0 ||
      result.diagnostics.some(issue => issue.code === 'UNSUPPORTED_XML_ELEMENT') ||
      containers(result.tree).some(node => node.shared.externalLibraries.length || node.items.some(item => item.kind === 'folder')) ||
      result.blocks.some(block => block.outputs.some(output => output.hasVariable === false) ||
        // Automatically split entry bodies share lexical scope and native order.
        // Keep these interconnected parts in their original graph on re-import.
        block.code.fragments.some(fragment => fragment.scope==='instance' && ['setup','loop'].includes(fragment.hostSection) &&
          fragment.conditionType!=='none' && /^(?:Инициализация|Основной цикл) · связанные фрагменты · \d+$/.test(fragment.codeName))) ||
      // Hidden include fragments carry native visibility/placement metadata which
      // the ordinary C++ projection cannot reproduce. Preserve their whole container.
      [...result.blocks, ...containers(result.tree).map(node => node.shared)].some(context =>
        context.code.fragments.some(fragment => fragment.additionalPlacements?.length || fragment.isNotViewInclude ||
          fragment.tokens.some(token=>token.isTextConstant && token.tag?.kind==='parameter'))) ||
      result.graph.nodes.some(node => node.type === 'UserCodeMultiBlockCPUParametr class') || hasNativeExtension(result));
  }

  const dependencyCache = new WeakMap();
  function professionalDependencies(result) {
    if (dependencyCache.has(result)) return dependencyCache.get(result);
    if ((!protectedProfessional(result) && result.format !== 'mixed') || !result.tree?.items) return [];
    const blocks = new Map(result.blocks.map(block => [block.key, block]));
    const scopes = containers(result.tree).map(container => {
      const keys = blockKeys(container);
      const fragments = [...(container.shared.code.fragments || []), ...keys.flatMap(key => blocks.get(key).code.fragments)];
      const regions = fragments.map(fragment => fragment.tokens.map(token => token.kind === 'text' ?
        token.text ?? '' : token.tag?.kind?.endsWith('-uuid') ? '_native_uuid' : 'native_value').join(''));
      const names = new Set(regions.flatMap(source => Object.keys(root.parseFunctions(source))));
      return { key: container.key, keys, regions, names };
    });
    const providers = new Map();
    for (const scope of scopes) for (const name of scope.names) {
      if (!providers.has(name)) providers.set(name, []);
      providers.get(name).push(scope);
    }
    const links = [];
    for (const scope of scopes) {
      const symbols = new Set();
      for (const source of scope.regions) {
        const tokens = root.cppTokens(source);
        for (const [index, token] of tokens.entries()) {
          if (!providers.has(token.text) || scope.names.has(token.text) || tokens[index + 1]?.text !== '(' ||
              ['.', '->', '::'].includes(tokens[index - 1]?.text)) continue;
          symbols.add(token.text);
        }
      }
      for (const symbol of symbols) links.push({ container: scope.key, from: scope.keys[0], symbol,
        targets: providers.get(symbol).flatMap(provider => provider.keys) });
    }
    dependencyCache.set(result, links);
    return links;
  }

  function recognize(result, keys, scopedBasic = false, scopedProfessional = false) {
    if (!keys.length || new Set(keys).size !== keys.length ||
        result.diagnostics.some(item => !nativeWarning(result, item))) return false;
    const catalogue = result.tree?.type === 'BlocksLibraryGroup';
    // FBD is an opaque catalogue entry, never a reconstructed C++ block.
    // Export the complete catalogue only as the unchanged verified original.
    if (result.opaqueBlocks?.length) return catalogue && same(keys, blockKeys(result.tree)) && 'opaque';
    if (result.format === 'professional') {
      if (temporaryArchive(result) && (!same(keys,blockKeys(result.tree)) || scopedProfessional)) return false;
      return (scopedProfessional || protectedProfessional(result)) && (same(keys, blockKeys(result.tree)) ||
        containers(result.tree).some(node => same(keys, blockKeys(node)))) && 'professional';
    }
    if (scopedBasic && result.format === 'legacy' && same(keys, blockKeys(result.tree)) &&
        result.dependencies.every(link => keys.includes(link.target))) return 'legacy';
    if (result.format !== 'legacy' || !catalogue || result.tree.items.some(node => node.format !== 'legacy') ||
        !same(keys, blockKeys(result.tree))) return false;
    const files = attachments(result);
    return (result.dependencies.length > 0 || files.length > 0) &&
      result.dependencies.every(link => keys.includes(link.target)) &&
      new Set(files.map(file => file.path)).size === files.length &&
      new Set(files.map(file => file.key)).size === files.length && 'legacy';
  }

  function projectArchive(result, selected, archive, core) {
    return reverse.project(result, { ...selected, scopedBasic: archive.scopedBasic, scopedProfessional: archive.scopedProfessional,
      nestedProjection: archive.nestedProjection === true, standaloneCodeProjection: archive.standaloneCodeProjection === true,
      structuralCodeProjection: archive.structuralCodeProjection === true, ordinaryProjectionFix: archive.ordinaryProjectionFix === true,
      completeInoProjection: archive.completeInoProjection === true,
      activeNativeProjection: archive.activeNativeProjection === true,
      nativeUuidProjection: archive.nativeUuidProjection === true, nativeOutputProjection: archive.nativeOutputProjection === true,
      nativeStringProjection: archive.nativeStringProjection === true, nativeOutputRoundtrip: archive.nativeOutputRoundtrip === true,
      nativeGenerationProjection: archive.nativeGenerationProjection === true, nativeContainerProjection: archive.nativeContainerProjection === true,
      nativeContainerCharChoices: archive.nativeContainerCharChoices === true,
      nativeContainerResourceProjection: archive.nativeContainerResourceProjection === true,
      nativeLiteralStringProjection: archive.nativeLiteralStringProjection === true,
      nativeParameterOrderProjection: archive.nativeParameterOrderProjection === true },
      { filename: archive.filename, core, physicalPinProjection: archive.physicalPinProjection === true,
        specialArrayProjection: archive.specialArrayProjection === true });
  }

  function inspect(archive) {
    if (!archive) return null;
    const cached = cache.get(archive);
    if (cached && cached.original === archive.original) return cached;
    reverse.validateArchive(archive);
    const result = root.ino2ubiReverseParser.parse(reverse.decode(archive.original));
    const required = Boolean(result.opaqueBlocks?.length || archive.physicalPinEdits?.length || archive.specialArrayEdits?.length ||
      archive.nativeFragmentEdits?.length) ||
      archive.scopedBasic || archive.scopedProfessional || protectedProfessional(result) ||
      result.diagnostics.some(issue => issue.severity === 'error') ||
      (result.format === 'legacy' && (result.dependencies.length || attachments(result).length)) ||
      archive.links.length || archive.files.length;
    const keys = archive.blocks.map(block => block.key);
    const mode = recognize(result, keys, archive.scopedBasic, archive.scopedProfessional);
    const option = reverse.choices(result).find(choice => mode && same(choice.keys, keys) &&
      (choice.tree === result.tree || mode === 'professional'));
    const selected = archive.scopedBasic && mode && !option ? { tree: result.tree, keys, package: true } : option;
    let baseline;
    const core = (mode === 'legacy' || mode === 'opaque') && selected ? root.ino2ubiPlatformDetection?.fromUbi(result, selected).profile?.core : undefined;
    if (selected) {
      baseline = projectArchive(result,selected,archive,core || '2.0.17').package;
      const native = baseline.reverseImport;
      if (!same(native.files, archive.files) || !same(native.links, archive.links)) baseline = undefined;
    }
    const inspected = { result, baseline, required, mode, core, original: archive.original };
    cache.set(archive, inspected);
    return inspected;
  }

  function unchangedStandalone(archive, workspace, project) {
    const inspected = inspect(archive), result = inspected?.result;
    if (!result || inspected.baseline || archive.blockers.length || result.blocks.length!==1 || archive.links.length || archive.linkedScope ||
        result.opaqueBlocks?.length || result.diagnostics.some(issue=>issue.severity==='error') ||
        archive.physicalPinEdits?.length || archive.specialArrayEdits?.length || archive.nativeFragmentEdits?.length ||
        result.tree.kind!=='block' && !result.tree.shared || workspace.adaptation || project?.roleReconstruction) return false;
    if (archive.files.length) reverse.archiveLibraries(archive,result);
    const choice = reverse.choices(result).find(option=>same(option.keys,archive.blocks.map(block=>block.key)));
    if (!choice) return false;
    const original = projectArchive(result,choice,archive,workspace.core);
    const fields = ({name,description,en,multiple,source,parsedSource,state})=>({name,description,en,multiple,source,parsedSource,state});
    if (project && (!original.package || !sameData(project.shared,original.package.shared) ||
        !same(packageShape(project.blocks),packageShape(original.package.blocks)) || project.name!==original.package.name)) return false;
    const base = original.workspace || keyedWorkspaces(original.package.blocks)[0]?.workspace;
    const detected = root.ino2ubiPlatformDetection.fromUbi(result,choice);
    if (detected.profile && detected.profile.id!==root.ino2ubiCompat.profileForWorkspace(workspace).id ||
        detected.controllerGroup && detected.controllerGroup!==workspace.controllerGroup ||
        archive.importTarget && !sameData(archive.importTarget,{core:workspace.core,controllerGroup:workspace.controllerGroup})) return false;
    return Boolean(base && sameData(fields(base),fields(workspace)));
  }

  function remaining(archive) {
    const inspected = inspect(archive);
    if (!inspected?.baseline) return archive.blockers;
    const verified = inspected.baseline.reverseImport.blockers;
    if (inspected.mode === 'professional') return verified;
    if (inspected.mode === 'opaque') return [...new Set([...verified, ...archive.blockers])];
    return [...new Set([...verified, ...archive.blockers])].filter(message => !reverse.legacyExportLimits.includes(message));
  }

  function editorSource(source, contacts) {
    const entries = {};
    const functions = root.parseFunctions(source, entries);
    if (!entries.setup || !entries.loop) fail('Нужны однозначные определения setup() и loop().');
    const parsed = root.parseArduinoCode(source);
    const ranges = [];
    const bodies = new Map();
    for (const [key, fn] of [...Object.entries(functions), ...Object.entries(entries)]) {
      ranges.push([fn.start, fn.end]);
      bodies.set(key, { signature: source.slice(fn.start, fn.bodyOpen).trim(),
        body: source.slice(fn.bodyOpen + 1, fn.end - 1).replace(/^\n|\n$/g, ''), editedBody: fn.body });
    }
    for (const item of contacts) {
      const info = parsed.variables[item.name];
      if (!info || info.role !== item.role) fail('Отсутствует исходное объявление «' + item.name + '».');
      // These lines are the editor representation of native I/O and parameters.
      const start = source.lastIndexOf('\n', info.position - 1) + 1;
      const end = source.indexOf('\n', info.position);
      const line = source.slice(start, end === -1 ? source.length : end);
      const code = root.maskComments(line).trim();
      if (!/^\s*[\w ]+\s+\w+(?:\s*=[\s\S]+?)?;\s*\/\/\s*(?:in|out|par)\b/.test(line) ||
          !code.endsWith(';') || root.cppTopLevelSeparators(code, ';').length !== 1) {
        fail('Объявление «' + item.name + '» должно оставаться одной строкой с маркером роли.');
      }
      ranges.push([start, end === -1 ? source.length : end]);
    }
    const outside = [];
    let pos = 0;
    for (const [start, end] of ranges.sort((a, b) => a[0] - b[0])) {
      if (start < pos) fail('Объявления и функции перекрываются.');
      outside.push(source.slice(pos, start));
      pos = end;
    }
    outside.push(source.slice(pos));
    const globals = outside.join('').split('\n').filter(line => line.trim() && line !== '// Реконструкция из UBI/UBL');
    return { parsed, bodies, globals };
  }

  const keysOf = item => Object.keys(item ?? {});
  function rejectGenerationEdits(state) {
    if (state.conditions?.length || state.codeParts?.length || state.visibilityGroups?.length || state.autoCommonCode ||
        Object.values(state.commonCode || {}).some(value => Array.isArray(value) ? value.length : Boolean(value))) {
      fail('Условия, группы видимости и дополнительные секции нельзя перенести в старый UBL.');
    }
  }

  function xmlEditor(result) {
    const document = new root.DOMParser().parseFromString(result.source.xml, 'application/xml');
    const elements = Array.from(document.getElementsByTagName('sixx.object'));
    const ids = new Map(elements.filter(el => attr(el, 'id') !== null).map(el => [attr(el, 'id'), el]));
    const references = new Map();
    for (const el of elements) {
      const ref = attr(el, 'idref');
      if (ref !== null) references.set(ref, (references.get(ref) || 0) + 1);
    }
    let next = 0;
    function newId() {
      do { next++; } while (ids.has(String(next)));
      return String(next);
    }
    const resolve = node => node && (ids.get(attr(node, 'idref')) || node);
    function field(node, name) {
      const matches = Array.from(node?.children || []).filter(child => attr(child, 'name') === name);
      if (matches.length !== 1) fail('Нельзя однозначно найти поле «' + name + '» в исходном XML.');
      return matches[0];
    }
    function writable(slot) {
      const target = resolve(slot);
      if (target === slot) {
        if (references.get(attr(slot, 'id'))) fail('Изменение общего поля «' + attr(slot, 'name') + '» затронуло бы другие определения.');
        return slot;
      }
      // The edited slot may refer to a Text or a scalar held by another
      // definition. Localize that value without changing the original target.
      const clone = target.cloneNode(true);
      clone.removeAttribute('sixx.name');
      for (const attribute of Array.from(slot.attributes)) {
        if (attribute.name !== 'sixx.idref') clone.setAttribute(attribute.name, attribute.value);
      }
      const copied = [clone, ...clone.getElementsByTagName('sixx.object')];
      const remap = new Map();
      for (const child of copied) if (attr(child, 'id') !== null) {
        const id = newId();
        remap.set(attr(child, 'id'), id);
        set(child, 'id', id);
        ids.set(id, child);
      }
      for (const child of copied) if (attr(child, 'idref') !== null) {
        const ref = remap.get(attr(child, 'idref')) || attr(child, 'idref');
        set(child, 'idref', ref);
        references.set(ref, (references.get(ref) || 0) + 1);
      }
      const ref = attr(slot, 'idref');
      references.set(ref, references.get(ref) - 1);
      slot.replaceWith(clone);
      return clone;
    }
    function scalar(slot, value, types = ['String']) {
      const node = resolve(slot);
      const type = attr(node, 'type');
      if (!types.includes(type) || node.children.length) fail('Неизвестное представление поля «' + attr(slot, 'name') + '».');
      if (types.includes('True') && types.includes('False')) {
        const next = value ? 'True' : 'False';
        if (type !== next) set(writable(slot), 'type', next);
      } else if (node.textContent !== String(value)) {
        if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(value))
          fail('Значение поля «' + attr(slot, 'name') + '» содержит символ, недопустимый в XML.');
        const leaf = writable(slot);
        // Keep XML comments and other metadata even inside scalar values.
        for (const child of Array.from(leaf.childNodes))
          if (child.nodeType === 3 || child.nodeType === 4) child.remove();
        if (value !== '') leaf.prepend(document.createTextNode(String(value)));
      }
    }
    function valueElement(type, value) {
      const el = document.createElement('sixx.object');
      set(el, 'type', type);
      el.textContent = value;
      return el;
    }
    function text(slot, value) {
      const original = resolve(slot);
      if (attr(original, 'type') === 'String') return scalar(slot, value);
      if (attr(original, 'type') !== 'Text') fail('Неподдерживаемое представление текста.');
      const previous = resolve(field(original, 'string')).textContent;
      if (previous === value) return;
      const node = writable(slot);
      const runArray = writable(field(node, 'runs'));
      const lengths = writable(field(runArray, 'runs'));
      const styles = resolve(field(runArray, 'values'));
      const length = Array.from(value).length;
      if (!previous && !lengths.children.length && !styles.children.length) {
        lengths.append(valueElement('SmallInteger', String(length)));
        writable(field(runArray, 'values')).append(valueElement('UndefinedObject', ''));
      } else {
        const [run] = lengths.children;
        if (lengths.children.length !== 1 || styles.children.length !== 1 ||
            attr(resolve(styles.firstElementChild), 'type') !== 'UndefinedObject' ||
            Number(resolve(run).textContent) !== Array.from(previous).length)
          fail('Изменение форматированного Text с несколькими стилями нельзя безопасно перенести.');
        // An empty Text in the reference uses empty run arrays. Preserve the
        // existing IDs when the old single run has a serialized identity.
        if (!length && [run, styles.firstElementChild].some(item => attr(item, 'id') !== null))
          fail('Полное удаление форматированного текста потребовало бы удалить исходный идентификатор SIXX.');
        if (length) scalar(run, length, ['SmallInteger']);
        else {
          run.remove();
          writable(field(runArray, 'values')).firstElementChild.remove();
        }
      }
      scalar(field(node, 'string'), value);
    }
    return { document, elements, ids, references, field, resolve, scalar, text, newId };
  }

  function parameterValue(name, info, value) {
    if (info.type === 'String') {
      const raw = String(value ?? '');
      if (!raw.startsWith('"')) return raw;
      try {
        const literal = JSON.parse(raw);
        if (typeof literal === 'string') return literal;
      } catch (_) { /* unsupported escape in an edited literal */ }
      fail('Параметр «' + name + '» требует строку или строковый литерал с поддерживаемыми escape-последовательностями.');
    }
    const normalized = root.ino2ubiProfessional.validateParameterDefault(name, { ...info, default: value });
    return info.type === 'bool' ? normalized === 'true' : normalized;
  }

  function fieldEdit(item, field, source, previousSource, editor, previousEditor, normalize = value => value) {
    const fromSource = !same(source[field], previousSource[field]);
    const fromEditor = !same(editor[field], previousEditor[field]);
    if (fromSource && fromEditor && !same(normalize(source[field]), normalize(editor[field])))
      fail('Различаются правки «' + field + '» параметра «' + item.name + '» в скетче и редакторе.');
    return { changed: fromSource || fromEditor, value: fromEditor ? editor[field] : source[field] };
  }

  function writeBlock(editor, block, current, baseline, core) {
    const { field, resolve, scalar, text, elements } = editor;
    const ws = current.workspace, base = baseline.workspace;
    if (ws.parsedSource !== ws.source) fail('Разберите изменённый скетч блока «' + current.name + '».');
    if ((core && ws.core !== core) || ws.adaptation) {
      const label = core && (root.ino2ubiCompat.profileForCore(core).board + ' Core ' + core);
      fail('Верните исходный профиль пакета' + (label ? ' (' + label + ')' : '') + ' и исходный API.');
    }
    if (ws.en !== base.en || (ws.multiple !== base.multiple && !base.multiple))
      fail('Изменение En или включение нескольких экземпляров требует перестройки нативных связей.');
    rejectGenerationEdits(ws.state);
    const node = elements[block.key];
    if (current.name !== baseline.name) {
      if (!/^[A-Za-z_]\w*$/.test(current.name)) fail('Внутреннее имя блока UBL должно быть идентификатором C++.');
      scalar(field(node, 'name'), current.name);
      scalar(field(node, 'label'), current.name);
    }
    if (ws.description !== base.description) text(field(node, 'info'), ws.description);
    if (ws.multiple !== base.multiple) scalar(field(node, 'notCanManyUse'), !ws.multiple, ['True', 'False']);
    const contacts = [...block.inputs, ...block.outputs, ...block.parameters];
    const previous = editorSource(base.source, contacts);
    const next = editorSource(ws.source, contacts);
    if (!same([...previous.bodies.keys()], [...next.bodies.keys()])) fail('Менять состав или порядок нативных функций пока нельзя.');
    if (previous.globals.length !== next.globals.length) fail('Изменён состав глобальных объявлений или директив нативного блока.');
    if (keysOf(ws.state.variables).some(name => !next.parsed.variables[name]) ||
        keysOf(ws.state.functions).some(name => !next.parsed.functions[name]))
      fail('Настройки редактора ссылаются на отсутствующие объявления или функции.');
    const declarations = block.code.declarations.filter(item => item.text?.trim());
    if (declarations.length !== next.globals.length) fail('Объявления скетча не сопоставлены с нативными полями.');
    for (const [index, line] of next.globals.entries()) {
      if (line === previous.globals[index]) continue;
      const item = declarations[index];
      const declaration = elements[item.key];
      if (item.type === 'CodeUserBlockDeclareSingleLineCommentBlock') {
        if (!line.trimStart().startsWith('//')) fail('Однострочный комментарий должен сохранить начало //.');
        scalar(field(declaration, 'text'), line.trimStart().slice(2));
      } else if (item.type === 'CodeUserBlockDeclareDefineBlock') {
        const match = /^\s*#\s*include\s+([<"][^>"]+[>"])\s*$/.exec(line);
        if (item.define !== '#include' || !match) fail('Изменено объявление, которое нельзя перенести как #include.');
        scalar(field(declaration, 'name'), match[1] + (item.name.endsWith('\n') ? '\n' : ''));
      } else {
        if (!/^[A-Za-z_]\w*$/.test(item.name)) fail('Не удалось сопоставить имя глобального объявления.');
        const match = new RegExp('^\\s*(.+?)\\s+(' + item.name + ')\\s*(;.*|=.*;.*)$').exec(line);
        if (!match || match[1].trim() !== item.firstPart || root.cppTopLevelSeparators(match[3], ';').length !== 1)
          fail('Для «' + item.name + '» допустима правка инициализатора исходного объявления.');
        scalar(field(declaration, 'lastPart'), match[3]);
      }
    }
    for (const [key, code] of next.bodies) {
      const original = previous.bodies.get(key);
      if (code.signature !== original.signature) fail('Изменена сигнатура функции «' + key + '».');
      const saved = ws.state.functions[key];
      const body = saved && saved.body !== code.editedBody ? saved.body : code.body;
      if (body === original.body) continue;
      const slot = key === 'setup' || key === 'loop' ? field(resolve(field(node, key + 'CodePart')), 'code') :
        field(elements[block.code.functions.find(fn => fn.name === key).key], 'functionBody');
      text(slot, body);
    }
    const editable = ['role', 'type', 'qualifiers', 'alias', 'description', 'default', 'value', 'species', 'minimumValue', 'maximumValue',
      'choices', 'checkboxText', 'unit', 'folder', 'scope', 'descriptionFormat', 'isInsertWithoutBrackets', 'condition', 'conditionType'];
    const interfaceNames = new Set(contacts.map(item => item.name));
    for (const [name, info] of Object.entries(ws.state.variables)) if (!interfaceNames.has(name)) {
      const plain = next.parsed.variables[name];
      if (editable.some(key => !same(info[key], plain?.[key]) && !same(info[key], base.state.variables[name]?.[key])))
        fail('Пользовательские настройки глобальной переменной «' + name + '» нельзя сохранить в старом UBL.');
    }
    for (const item of contacts) {
      const old = base.state.variables[item.name];
      const info = ws.state.variables[item.name];
      const fresh = next.parsed.variables[item.name];
      const sourceOld = previous.parsed.variables[item.name];
      const allowed = item.role === 'parameter' ? ['default', 'description', 'minimumValue', 'maximumValue'] : [];
      for (const key of editable.filter(key => !allowed.includes(key))) {
        if (!info || !same(info[key], old[key]) || !same(fresh[key], sourceOld[key]))
          fail('Настройку «' + key + '» контакта или параметра «' + item.name + '» нельзя изменить без перестройки нативного интерфейса.');
      }
      if (item.role !== 'parameter') continue;
      const parameter = elements[item.key];
      const description = fieldEdit(item, 'description', fresh, sourceOld, info, old);
      if (description.changed) text(field(parameter, 'comment'), description.value ?? '');
      const defaultValue = fieldEdit(item, 'default', fresh, sourceOld, info, old, value => parameterValue(item.name, info, value));
      let value = item.defaultValue;
      if (defaultValue.changed) {
        if (defaultValue.value == null) fail('Параметр «' + item.name + '» должен иметь значение по умолчанию.');
        value = parameterValue(item.name, info, defaultValue.value);
        const slot = info.type === 'bool' ? 'booleanDefaultValue' : info.type === 'String' ? 'stringDefaultValue' : 'numberDefaultValue';
        scalar(field(parameter, slot), value, info.type === 'bool' ? ['True', 'False'] :
          info.type === 'String' ? ['String'] : ['SmallInteger', 'LargePositiveInteger', 'LargeNegativeInteger', 'Float']);
      }
      for (const [key, flag, slot] of [['minimumValue', 'hasDownRange', 'downRangeValue'], ['maximumValue', 'hasUpRange', 'upRangeValue']]) {
        const hasBound = info[key] != null && info[key] !== '';
        const bound = hasBound ? parameterValue(item.name, info, info[key]) : null;
        if ((defaultValue.changed || !same(info[key], old[key])) && hasBound &&
            (key === 'minimumValue' ? Number(value) < Number(bound) : Number(value) > Number(bound)))
          fail('Значение «' + item.name + '» выходит за заданную границу.');
        if (same(info[key], old[key])) continue;
        scalar(field(parameter, flag), hasBound, ['True', 'False']);
        if (hasBound) scalar(field(parameter, slot), bound, ['SmallInteger', 'LargePositiveInteger', 'LargeNegativeInteger', 'Float']);
      }
    }
  }

  function signature(result) {
    const identity = key => result.graph.nodes[key]?.id;
    return {
      catalogue: [result.tree.sixxId, result.tree.descriptor?.sixxId, result.tree.descriptor?.logicalId?.value],
      blocks: result.blocks.map(block => [block.sixxId, block.logicalId?.value,
        ...[block.inputs, block.outputs, block.parameters].map(items => items.map(item =>
          [item.name, item.sixxId, item.logicalId?.value, item.adapter.sixxId, item.adapter.logicalId?.value,
            item.dataType?.type, item.owner?.sixxId]))]),
      definitions: result.relatedDefinitions.map(item => [item.sixxId, item.logicalId?.value]).sort(),
      links: [...new Set(result.dependencies.map(link => [identity(link.from), link.symbol, identity(link.target)].join('/')))].sort(),
      files: attachments(result).map(file => [file.path, file.hex]).sort()
    };
  }

  function serialize(document) {
    const serialized = new root.XMLSerializer().serializeToString(document)
      .replace(/^<\?xml[ \t\r\n][^?]*\?>\r?\n?/, '').replace(/\r/g, '&#13;');
    const xml = '<?xml version="1.0" encoding="UTF-16"?>\n' + serialized;
    return { xml, bytes: root.ino2ubiProfessional.utf16le(xml) };
  }

  const exportIdValue = /^(?:\d+|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})$/i;
  const canonicalId = value => value.includes('-') ? value.toLowerCase() : value.replace(/^0+(?=\d)/,'');
  const logicalIdentityNodes = result => result.graph.nodes.filter(node =>
    ['id','oldId','nodeId'].includes(node.name) && ['SmallInteger','String'].includes(node.type) &&
    exportIdValue.test(node.text));

  function newExportIdentity(result, reserved = []) {
    if (!Array.isArray(reserved) || reserved.some(value=>typeof value!=='string'||!exportIdValue.test(value)))
      fail('Повреждён список исходных логических ID.');
    return {version:1, single:result.blocks.length===1,
      reserved:[...new Set([...reserved,...logicalIdentityNodes(result).map(node=>node.text)].map(canonicalId))], entries:[]};
  }

  function restoreExportIdentity(identity) {
    if (identity === undefined) return undefined;
    if (!identity || identity.version !== 1 || typeof identity.single !== 'boolean' ||
        !Array.isArray(identity.reserved) || !Array.isArray(identity.entries) ||
        identity.reserved.some(value=>typeof value!=='string'||!exportIdValue.test(value)))
      fail('Повреждены идентификаторы независимого экспорта в JSON.');
    const keys = new Set(), used = new Set(identity.reserved.map(canonicalId));
    for (const entry of identity.entries) {
      if (!Array.isArray(entry) || entry.length!==2 || typeof entry[0]!=='string' || !entry[0] ||
          typeof entry[1]!=='string' || !exportIdValue.test(entry[1]) || keys.has(entry[0]) || used.has(canonicalId(entry[1])))
        fail('Повторяющийся или недопустимый идентификатор независимого экспорта.');
      const uuid=entry[1].includes('-');
      if (uuid ? !entry[0].startsWith('uuid:') || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(entry[1]) :
          !entry[0].startsWith('number:') || !/^\d{9}$/.test(entry[1]) || Number(entry[1])<100000000 || Number(entry[1])>=250000000)
        fail('Тип логического идентификатора независимого экспорта не подтверждён.');
      keys.add(entry[0]); used.add(canonicalId(entry[1]));
    }
    return {version:1,single:identity.single,reserved:[...identity.reserved],entries:identity.entries.map(entry=>[...entry])};
  }

  // The native writer and the generators continue to validate their own SIXX
  // graph. At publication, change only logical identities and their known
  // scalar references; sixx.id/idref and all code tags remain serialization-local.
  function independentExport(output, saved, nativeGraph) {
    const bytes = output.bytes || root.ino2ubiProfessional.utf16le(output.xml);
    const result = root.ino2ubiReverseParser.parse(bytes);
    if (!result.graph || !result.blocks.length || result.opaqueBlocks?.length || result.diagnostics.some(issue=>issue.severity==='error'))
      fail('Нельзя подтвердить идентичность независимого экспорта: исходный граф SIXX неполон.');
    const identity = restoreExportIdentity(saved), entries = new Map(identity.entries);
    const used = new Set([...identity.reserved,...entries.values()].map(canonicalId));
    const editor = xmlEditor(result), definitions = logicalIdentityNodes(result);
    const map = new Map(), changed = new Map(), paths = new Map(), counts = new Map();
    for (const node of result.graph.nodes) {
      const parent = paths.get(node.parent) || '';
      const label = node.name || node.type || 'object';
      const group = JSON.stringify([node.parent,label]);
      const count = counts.get(group) || 0;
      counts.set(group,count+1);
      paths.set(node.key,parent+'/'+JSON.stringify([label,count]));
    }
    const blockOwners = new Set(result.blocks.map(block=>block.key));
    if (result.blocks.some(block=>!definitions.some(node=>node.key===block.logicalId?.key)))
      fail('Логический идентификатор одного из блоков не подтверждён.');
    function replace(node, value) {
      const element = editor.elements[node.key];
      if (element.children.length || element.textContent !== node.text) fail('Неоднозначное поле логического ID SIXX.');
      for (const child of Array.from(element.childNodes)) if (child.nodeType===3 || child.nodeType===4) child.remove();
      element.prepend(editor.document.createTextNode(value));
      changed.set(node.key,value);
    }
    for (const node of definitions) {
      const uuid = node.text.includes('-');
      let replacement = map.get(node.text);
      if (replacement === undefined) {
        const owner = identity.single && result.blocks.length===1 ?
          blockOwners.has(node.parent) ? 'block' : node.parent===result.tree.shared?.key ? 'container' : undefined : undefined;
        const slot = (uuid?'uuid:':'number:') + (owner ? owner+':'+node.name : nativeGraph ? 'native:'+node.text : 'generated:'+paths.get(node.key));
        replacement = entries.get(slot);
        if (!replacement) {
          if (uuid) {
            do { replacement = root.uuidv4(); } while (used.has(replacement));
            used.add(replacement);
          } else replacement = root.ino2ubiProfessional.freshLogicalId(used);
          entries.set(slot,replacement);
        }
        map.set(node.text,replacement);
      } else if (node.type==='SmallInteger') fail('Повторяющийся числовой логический ID: '+node.text+'.');
      replace(node,replacement);
    }
    for (const node of result.graph.nodes) {
      if (changed.has(node.key) || !map.has(node.text)) continue;
      const parent = result.graph.nodes[node.parent];
      if (['expandElements','extLibsIDs'].includes(parent?.name) ||
          node.name==='selectedIdString' && parent?.type==='UserCodeMiltiBlockEditorPositiomStore')
        replace(node,map.get(node.text));
      else if (/id(?:s|string)?$/i.test(node.name || '') || /ids$/i.test(parent?.name || ''))
        fail('Неизвестная логическая ссылка «'+(node.name || parent.name)+'»; независимый экспорт не подтверждён.');
    }
    if (new Set(map.values()).size!==map.size) fail('Конфликт новых логических идентификаторов блока.');
    const rewritten = serialize(editor.document), checked = root.ino2ubiReverseParser.parse(rewritten.bytes);
    if (!checked.graph || !sameData(checked.graph.nodes,result.graph.nodes.map(node=>changed.has(node.key)?
      {...node,text:changed.get(node.key)}:node)) || !sameData(checked.diagnostics,result.diagnostics))
      fail('Независимый экспорт изменил защищённые связи или данные SIXX.');
    return {output:{...output,...rewritten},identity:{...identity,entries:[...entries]}};
  }

  function packageShape(nodes) {
    return nodes.map(node => [node.id, node.name, node.blocks ? packageShape(node.blocks) : null]);
  }

  function keyedWorkspaces(nodes) {
    return nodes.flatMap(node => node.blocks ? keyedWorkspaces(node.blocks) : [node]);
  }

  function normalized(text) {
    return text.replace(/\r\n?/g, '\n');
  }

  function changedRange(before, after) {
    let start = 0, end = before.length, nextEnd = after.length;
    while (start < end && start < nextEnd && before[start] === after[start]) start++;
    while (end > start && nextEnd > start && before[end - 1] === after[nextEnd - 1]) { end--; nextEnd--; }
    return { start, end, replacement: after.slice(start, nextEnd) };
  }

  function patchText(editor, tokens, before, after, patches, unwrap = false) {
    if (before === after) return;
    const { start, end, replacement } = changedRange(before, after);
    const candidates = [];
    for (const token of tokens) {
      if (token.kind !== 'text' || token.isComment || token.isTextConstant || !token.text?.trim()) continue;
      const original = normalized(token.text);
      const body = unwrap && /^\{\n([\s\S]*)\n\}\n$/.exec(original);
      const text = body ? body[1] : original;
      if (!text.length) continue;
      const offset = before.indexOf(text);
      if (offset < 0 || before.indexOf(text, offset + 1) >= 0 || start < offset || end > offset + text.length) continue;
      const owner = editor.elements[token.key];
      const slot = editor.field(owner, 'value');
      let shared = false;
      for (let parent = owner; parent && !['UserCodeMultiBlock', 'UserCodeMultiBlockBlockInstance'].includes(attr(parent, 'type'));
        parent = parent.parentElement) {
        if (editor.references.get(attr(parent, 'id'))) { shared = true; break; }
      }
      if (shared || editor.resolve(slot) !== slot || editor.references.get(attr(slot, 'id')) || patches.has(slot)) continue;
      const units = token.text.match(/\r\n|[\s\S]/g);
      const rawOffset = index => units.slice(0, index + (body ? 2 : 0)).join('').length;
      const originalStart = rawOffset(start - offset), originalEnd = rawOffset(end - offset);
      const newline = /\r\n?|\n/.exec(token.text)?.[0] || '\n';
      if (/[\r\n]/.test(replacement) && new Set(token.text.match(/\r\n?|\n/g)).size > 1) continue;
      candidates.push([slot, token.text.slice(0, originalStart) + replacement.replace(/\n/g, newline) +
        token.text.slice(originalEnd)]);
    }
    if (candidates.length !== 1) fail('Правка затрагивает нативный тег, условие, общее поле или неоднозначный участок C++. Измените один однозначный текстовый фрагмент.');
    const [slot, value] = candidates[0];
    patches.set(slot, value);
  }

  function matchingFragments(block, part) {
    return block.code.fragments.filter(fragment => (part.nativeKey === undefined ?
      fragment.codeName === part.name : fragment.key === part.nativeKey) &&
      fragment.hostSection === part.section && fragment.hostPosition === part.position &&
      (fragment.scope === 'instance' ? 'instance' : 'common') === part.scope);
  }

  function warningOptions({ result }, blockId, state, index, source) {
    const block = result.blocks.find(item => item.key === blockId);
    const shared = containers(result.tree).find(node => blockKeys(node).includes(blockId))?.shared;
    const byKey = new Map([...(shared?.conditions || []), ...block.conditions].map(condition => [condition.key, condition]));
    const convert = parts => parts.flatMap(part => {
      if (part.kind === 'link') return part.operator === undefined ? [] : [part.operator];
      if (part.kind === 'group') return [{ parts: convert(part.parts), not: part.isNot }];
      if (part.kind !== 'comparison' || part.operand?.kind !== 'parameter' || part.operand.target?.key == null) return [{}];
      return [{ parameter: String(part.operand.target.key), operator: part.comparison, value: part.value, not: part.isNot }];
    });
    const conditionParts = part => {
      const fragments = matchingFragments(block, part);
      const condition = fragments.length === 1 && byKey.get(fragments[0].condition?.key);
      return condition && convert(condition.parts || []);
    };
    const original = [...block.code.fragments, ...(shared?.code.fragments || [])].map(fragment =>
      fragment.tokens.map(token => token.text || '').join('')).join('\n');
    return root.ino2ubiCppWarnings.nativeOptions(state, index, source + '\n' + original, conditionParts);
  }

  function patchProfessional(editor, original, current, block, patches, locked, inspected) {
    const base = original.workspace, next = current.workspace;
    const stable = ws => [ws.name, ws.description, ws.en, ws.multiple, ws.adaptation];
    if (!same(stable(base), stable(next)) || next.source !== next.parsedSource)
      fail('Сохраните исходные настройки Professional и разберите изменённый код.');
    const beforeSource = base.source, nextSource = next.source;
    if (locked && (beforeSource !== nextSource || !same(base.state.codeParts, next.state.codeParts)))
      fail('Исходный блок Professional защищён от редактирования.');
    const fragments = block.code.fragments;
    if (beforeSource !== nextSource) {
      const main = base.state.nativeMainFragments;
      const tokens = fragments.filter(part => main ? main.includes(part.key) :
        part.scope === 'instance' && (part.conditionType ?? 'none') === 'none' && part.hostSection !== 'declare')
        .flatMap(part => part.tokens);
      patchText(editor, tokens, beforeSource, nextSource, patches, true);
    }
    const oldParts = base.state.codeParts || [], newParts = next.state.codeParts || [];
    if (oldParts.length !== newParts.length) fail('Состав фрагментов Professional доступен только для чтения.');
    for (const [index, part] of oldParts.entries()) {
      const { source, ...metadata } = part, { source: edited, ...nextMetadata } = newParts[index];
      if (!sameData(metadata, nextMetadata)) fail('Настройки фрагмента Professional доступны только для чтения.');
      if (source === edited) continue;
      const matching = matchingFragments(block, part);
      if (matching.length !== 1) fail('Неоднозначные фрагменты доступны только для чтения.');
      if (part.nativeReadOnly || matching[0].additionalPlacements?.length)
        fail('Фрагмент с защищённым условием, тегами или несколькими размещениями доступен только для чтения.');
      if ((matching[0].conditionType ?? 'none') !== 'none' &&
          !root.ino2ubiCppWarnings.permitsSuppression(source, edited,
            warningOptions(inspected, block.key, base.state, index, base.source)))
        fail('В условном фрагменте допустимо только проверенное локальное подавление предупреждения.');
      patchText(editor, matching[0].tokens, source, edited, patches);
    }
    const { codeParts: unused, ...state } = next.state;
    const { codeParts: previous, ...baseState } = base.state;
    const fresh = beforeSource === nextSource ? {} : root.parseArduinoCode(nextSource);
    const old = beforeSource === nextSource ? {} : root.parseArduinoCode(beforeSource);
    for (const name of new Set([...Object.keys(state), ...Object.keys(baseState)])) {
      if (sameData(state[name], baseState[name])) continue;
      if (['entry_points', 'global_section_raw', 'global_declarations_raw', 'declaration_order'].includes(name) &&
          same(state[name], fresh[name]) && same(baseState[name], old[name])) continue;
      fail('Поле редактора «' + name + '» связано с нативными данными и доступно только для чтения.');
    }
  }

  const pooledScalar = /^(?:String|Symbol|ColorValue|SmallInteger|Large(?:Positive|Negative)Integer|Float|Double|True|False|UndefinedObject|UserCodeMultiBlockSubCondition\w+Operator class)$/;
  const pooledClass = /^(?:Boolean|Byte|SignedByte|Integer|UnsignedInteger|Long|UnsignedLong|Char|String|Float|Double)DataType class$/;
  const dataTypeLeaf = (type, field, size) => size === 0 && pooledClass.test(type + ' class') &&
    ['type', 'valueType', 'instanceCollection'].includes(field);

  function detachable(node) {
    const type = attr(node, 'type') || '';
    if (pooledScalar.test(type)) return !node.children.length;
    if (attr(node, 'env') === 'Arduino' && dataTypeLeaf(type, attr(node, 'name'), node.children.length)) return true;
    if (type === 'OrderedCollection' && attr(node, 'name') === 'instanceCollection' &&
        pooledClass.test(attr(node.parentElement, 'type') || ''))
      return Array.from(node.children).every(item => item.tagName === 'sixx.object' && !item.children.length &&
        (attr(item, 'type') === attr(node.parentElement, 'type').replace(/ class$/, '') || attr(item, 'idref') !== null));
    if (!pooledClass.test(type)) return false;
    return Array.from(node.children).every(child => {
      const name = attr(child, 'name');
      if (name === 'instanceCollection') return attr(child, 'idref') !== null || attr(child, 'type') === 'OrderedCollection' &&
        Array.from(child.children).every(item => item.tagName === 'sixx.object' && !item.children.length &&
          (attr(item, 'type') === type.replace(/ class$/, '') || attr(item, 'idref') !== null));
      return ['color', 'colorSymbol'].includes(name) && (attr(child, 'idref') !== null || detachable(child));
    });
  }

  function extractContainer(editor, node) {
    const container = editor.elements[node.key];
    const local = new Map([container, ...container.getElementsByTagName('sixx.object')]
      .filter(entry => attr(entry, 'id') !== null).map(entry => [attr(entry, 'id'), entry]));
    function registerChildren(parent) {
      for (const child of Array.from(parent.children)) {
        if (child.tagName !== 'sixx.object') continue;
        const id = attr(child, 'id');
        if (id !== null && local.has(id)) {
          const ref = editor.document.createElement('sixx.object');
          set(ref, 'idref', id);
          if (attr(child, 'name') !== null) set(ref, 'name', attr(child, 'name'));
          child.replaceWith(ref);
        } else {
          if (id !== null) local.set(id, child);
          registerChildren(child);
        }
      }
    }
    function visit(slot) {
      const ref = attr(slot, 'idref');
      if (ref === null || local.has(ref)) {
        Array.from(slot.children).forEach(visit);
        return;
      }
      const target = editor.ids.get(ref);
      if (!target || !detachable(target) || Array.from(slot.attributes).some(attribute =>
        !['sixx.name', 'sixx.idref'].includes(attribute.name))) {
        // DataType instance pools contain leaf objects of the corresponding class.
        if (!target || !pooledClass.test((attr(target, 'type') || '') + ' class') ||
            target.children.length || attr(target.parentElement, 'name') !== 'instanceCollection' ||
            Array.from(slot.attributes).some(attribute => !['sixx.name', 'sixx.idref'].includes(attribute.name)))
          fail('Ссылка SIXX ' + ref + ' выходит за пределы контейнера Professional. Экспортируйте полный пакет .ubl.');
      }
      const clone = target.cloneNode(true);
      clone.removeAttribute('sixx.name');
      if (attr(slot, 'name') !== null) set(clone, 'name', attr(slot, 'name'));
      slot.replaceWith(clone);
      local.set(ref, clone);
      registerChildren(clone);
      Array.from(clone.children).forEach(visit);
    }
    visit(container);
    if (container !== editor.document.documentElement) {
      container.remove();
      editor.document.replaceChild(container, editor.document.documentElement);
      container.removeAttribute('sixx.name');
    }
  }

  function verifyContainer(before, originalKey, standalone, outputKey = standalone.graph.root) {
    const source = before.graph.nodes, after = standalone.graph.nodes;
    const visited = new Set(), pending = [[originalKey, outputKey, true]];
    while (pending.length) {
      let [first, second, rootSlot] = pending.pop();
      const a = source[first], b = after[second];
      if (!a || !b || (!rootSlot && a.name !== b.name) ||
          (a.ref ?? a.id) !== (b.ref ?? b.id)) return false;
      first = a.target ?? first;
      second = b.target ?? second;
      if (visited.has(first + '/' + second)) continue;
      visited.add(first + '/' + second);
      const left = source[first], right = after[second];
      if (left.type !== right.type || left.env !== right.env || left.text !== right.text ||
          left.children.length !== right.children.length) return false;
      left.children.forEach((child, index) => pending.push([child, right.children[index], false]));
    }
    return true;
  }

  function catalogueScopes(result) {
    const scopes = [], groups = new Map(), parent = new Map();
    const collect = node => {
      if (node.shared || node.block !== undefined) {
        scopes.push(node);
        return [node];
      }
      const members = (node.items || []).flatMap(child => {
        parent.set(child.key, node.key);
        return collect(child);
      });
      groups.set(node.key, { node, members });
      return members;
    };
    collect(result.tree);
    const owners = new Map(scopes.map(node => [node.key, node.key]));
    const nodes = result.graph.nodes;
    const owner = key => {
      const trail = [];
      while (key !== undefined && !owners.has(key)) {
        trail.push(key);
        key = nodes[key].parent;
      }
      const found = owners.get(key);
      for (const item of trail) owners.set(item, found);
      return found;
    };
    const edges = new Map(scopes.map(node => [node.key, new Set()]));
    const connect = (from, to) => {
      if (edges.has(from) && to !== undefined && from !== to) edges.get(from).add(to);
    };
    const blockOwners = new Map(scopes.flatMap(node => blockKeys(node).map(key => [key, node.key])));
    for (const link of result.dependencies)
      for (const target of link.candidates) connect(blockOwners.get(link.from), blockOwners.get(target.block));
    for (const link of professionalDependencies(result))
      for (const target of link.targets) connect(link.container, blockOwners.get(target));
    for (const slot of nodes) {
      if (slot.target === undefined) continue;
      const target = nodes[slot.target];
      // Shared primitive values and type pools are serialization details.
      if (pooledScalar.test(target.type || '') || pooledClass.test(target.type || '') ||
          (target.name === 'instanceCollection' && pooledClass.test(nodes[target.parent]?.type || '')) ||
          (target.env === 'Arduino' && dataTypeLeaf(target.type, target.name || nodes[target.parent]?.name,
            target.children.length))) continue;
      connect(owner(slot.key), owner(slot.target));
    }
    return { scopes, groups, parent, edges };
  }

  function isolate(result, option) {
    const editor = xmlEditor(result);
    const keys = new Set(option.scopeKeys);
    const assertOriginalGraph = node => {
      const pending = [node.key], seen = new Set();
      while (pending.length) {
        const key = pending.pop();
        if (seen.has(key)) continue;
        seen.add(key);
        const entry = result.graph.nodes[key];
        if ((entry.ref !== undefined && entry.target === undefined) ||
            (entry.id !== undefined && result.graph.byId.get(entry.id) !== key))
          fail('В выбранном блоке или пакете есть повреждённые ссылки.');
        if (entry.target !== undefined) pending.push(entry.target);
        for (const child of entry.children) pending.push(child);
      }
    };
    for (const scope of option.scopeNodes) assertOriginalGraph(scope);
    const explicitGroup = option.entry !== undefined && result.graph.nodes[option.entry].type === 'BlocksLibraryGroup';
    if (explicitGroup) assertOriginalGraph({ key: option.entry });
    function prune(node) {
      if (keys.has(node.key) || (explicitGroup && node.key === option.entry)) return true;
      if (node.type !== 'BlocksLibraryGroup') return false;
      const keep = new Set(node.items.filter(prune).map(item => item.key));
      const collection = editor.field(editor.elements[node.key], 'elements');
      if (!collection || attr(collection, 'idref') !== null)
        fail('Не удалось отделить выбранные элементы каталога без изменения общей коллекции.');
      const slots = Array.from(collection.children);
      if (slots.length !== node.items.length) fail('Состав исходной папки не подтверждён.');
      for (const [index, slot] of slots.entries()) if (!keep.has(node.items[index].key)) slot.remove();
      return keep.size > 0;
    }
    if (!prune(option.scopeRoot)) fail('Выбранный блок отсутствует в каталоге.');
    const kept = editor.elements[option.scopeRoot.key];
    const indices = new Map(editor.elements.map((element, key) => [element, key]));
    for (const element of [kept, ...kept.getElementsByTagName('sixx.object')]) {
      const entry = result.graph.nodes[indices.get(element)];
      if ((entry.ref !== undefined && entry.target === undefined) ||
          (entry.id !== undefined && result.graph.byId.get(entry.id) !== entry.key))
        fail('В выбранном блоке или пакете есть повреждённые ссылки.');
    }
    extractContainer(editor, option.scopeRoot);
    const scoped = root.ino2ubiReverseParser.parse(serialize(editor.document).bytes);
    const expected = option.keys.map(key => result.graph.nodes[key].id);
    if (!same(expected, scoped.blocks.map(block => block.sixxId)))
      fail('Не удалось сохранить порядок и идентификаторы блоков выбранного пакета.');
    const scopedScopes = catalogueScopes(scoped).scopes;
    if (scopedScopes.length !== option.scopeNodes.length)
      fail('Не удалось подтвердить состав выбранного каталога.');
    for (const [index, scope] of option.scopeNodes.entries()) {
      const id = result.graph.nodes[scope.key].id;
      const key = id === undefined ? scopedScopes[index].key : scoped.graph?.byId.get(id);
      if (key === undefined || !verifyContainer(result, scope.key, scoped, key))
        fail('Не удалось подтвердить целостность выбранного блока или пакета.');
    }
    return scoped;
  }

  function verifyProfessionalStructure(project, baseline) {
    if (!baseline || !same(packageShape(project.blocks), packageShape(baseline.blocks)) || project.name !== baseline.name ||
        project.layout !== baseline.layout || !sameData(project.shared, baseline.shared))
      fail('Иерархия, названия и общая область Professional доступны только для чтения.');
  }

  function editNativeParameters(editor, result, pinEdits, arrayEdits, current) {
    const professional = root.ino2ubiProfessional;
    const changed = new Map(), appended = new Map(), edited = new Set(), names = new Map();
    const characteristics = editor.elements.filter(el => attr(el, 'type') === professional.digitalInputCharacteristic &&
      attr(el, 'env') === 'Arduino' && attr(el, 'id') !== null && !el.children.length && !el.textContent.trim());
    const logicalIds = new Set(editor.elements.filter(el => attr(el, 'type') === 'SmallInteger').map(el => el.textContent.trim()));
    let logical = 100000000;
    function value(parent, name, type, env, text) {
      const el = editor.document.createElement('sixx.object');
      const id = editor.newId();
      set(el, 'id', id); set(el, 'type', type); set(el, 'env', env);
      if (name !== null) set(el, 'name', name);
      if (text !== undefined) el.textContent = text;
      editor.ids.set(id, el);
      parent.appendChild(el);
      return el;
    }
    const core = (parent, name, type, text) => value(parent, name, type, 'Core', text);
    const ard = (parent, name, type) => value(parent, name, type, 'Arduino');
    const graphics = (parent, name, type, text) => value(parent, name, type, 'Graphics', text);
    function logicalId(parent) {
      while (logicalIds.has(String(logical))) logical++;
      core(parent, 'id', 'SmallInteger', String(logical++));
    }
    function linked(parent, name, target) {
      const el = editor.document.createElement('sixx.object');
      if (name !== null) set(el, 'name', name);
      set(el, 'idref', attr(target, 'id'));
      parent.appendChild(el);
    }
    function collection(owner, name, type) {
      const library = editor.field(owner, name);
      const items = editor.field(library, 'items');
      if (attr(library, 'type') !== type || attr(library, 'idref') !== null || attr(items, 'idref') !== null ||
          attr(items, 'type') !== 'OrderedCollection' || editor.references.get(attr(library, 'id')) ||
          editor.references.get(attr(items, 'id')))
        fail('Библиотека нативных параметров общая или имеет неизвестную структуру.');
      if (!appended.has(items)) appended.set(items, Array.from(items.children));
      return items;
    }
    const batches = [
      { edits: pinEdits, parameters: reverse.physicalPins, id: 'pinId', kind: 'Физический пин',
        owns: entry => entry.scope === 'instance' },
      { edits: arrayEdits, parameters: reverse.specialArrays, id: 'arrayId', kind: 'Специальный массив',
        owns: entry => entry.scope === 'instance' || entry.scope === 'block-common' }
    ];
    const nativeFilters = editor.elements.filter(el => ['String','int','unsigned long'].some(type =>
      attr(el, 'type') === professional.arrayFilterClass(type)) && attr(el, 'env') === 'Arduino' && attr(el, 'id') !== null);
    for (const spec of batches) for (const edit of spec.edits) {
      const block = result.blocks.find(item => item.sixxId === edit.blockId);
      if (!block || !current.some(item => item.id === block.key) || block.settings.isReadOnly ||
          containers(result.tree).some(node => node.shared.settings.isReadOnly && blockKeys(node).includes(block.key)))
        fail('Выбранный экземпляр Professional отсутствует или доступен только для чтения.');
      const parameters = spec.parameters(result, block.key);
      const nameKey = spec.id + ':' + block.key;
      if (!names.has(nameKey)) names.set(nameKey, { parameters, used: new Map(parameters.map(item => [item.key, item.name])) });
      const { used } = names.get(nameKey);
      const id = edit[spec.id];
      if (id !== undefined) {
        const parameter = parameters.find(item => item.sixxId === id && spec.owns(item));
        if (!parameter || edited.has(parameter.key) || result.blocks.some(item => item !== block &&
            spec.parameters(result, item.key).some(other => other.key === parameter.key)))
          fail(spec.kind + ' общий, отсутствует или указан неоднозначно.');
        edited.add(parameter.key);
        const slot = editor.field(editor.elements[parameter.key], 'name');
        if (attr(slot, 'idref') !== null || attr(slot, 'type') !== 'String' || slot.children.length ||
            editor.references.get(attr(slot, 'id')))
          fail('Название нативного параметра использует общее или неизвестное представление.');
        if (slot.textContent === edit.name) continue;
        editor.scalar(slot, edit.name);
        changed.set(slot, edit.name);
        used.set(parameter.key, edit.name);
      } else {
        const owner = editor.elements[block.key];
        const items = collection(owner, 'instanceParametrsLibrary', 'UserCodeMultiBlockParametrsLibrary');
        const view = collection(owner, 'userDataParametrsView', 'UserCodeMultiBlockEditorUserDataParametrsView');
        const preceding = el => owner.contains(el) &&
          ((el.compareDocumentPosition(items) & root.Node.DOCUMENT_POSITION_FOLLOWING) || items.contains(el));
        const writer = { ard, core, graphics, logicalId, linked };
        if (spec.id === 'pinId') {
          const digitalInput = characteristics.find(preceding);
          const { pin, characteristic } = professional.appendPhysicalPin(items, view, edit.name, { ...writer, digitalInput });
          if (!digitalInput) characteristics.push(characteristic);
          used.set(attr(pin, 'id'), edit.name);
        } else {
          const existingFilter = nativeFilters.find(el => attr(el, 'type') === professional.arrayFilterClass(edit.filter) &&
            preceding(el) && Array.from(el.children).some(slot => attr(slot, 'name') === 'instanceCollection'));
          const array = professional.appendSpecialArray(items, view, edit.name, edit.filter, { ...writer, existingFilter });
          if (!existingFilter) nativeFilters.push(editor.field(array, 'usedFilters').firstElementChild);
          used.set(attr(array, 'id'), edit.name);
        }
      }
    }
    for (const { parameters, used } of names.values()) {
      const counts = list => list.reduce((map, name) => map.set(name, (map.get(name) || 0) + 1), new Map());
      const oldCounts = counts(parameters.map(item => item.name));
      for (const [name, count] of counts([...used.values()])) {
        if (count > Math.max(1, oldCounts.get(name) || 0)) fail('Название нативного параметра уже используется: ' + name);
      }
    }
    return { changed, appended };
  }

  function checkEditedGraph(editor, original, checked, { changed, appended, types = new Map(), fields = new Map() }) {
    const slots = Array.from(editor.document.getElementsByTagName('sixx.object'));
    const keys = new Map(slots.map((el, index) => [el, index]));
    const key = index => keys.get(editor.elements[index]);
    if (slots.length !== checked.graph.nodes.length || original.graph.nodes.some(node => {
      const el = editor.elements[node.key];
      const children = appended.has(el) ? Array.from(el.children).filter(child => keys.has(child)).map(child => keys.get(child)) :
        node.children.map(key);
      return !sameData(checked.graph.nodes[key(node.key)], { ...node, key: key(node.key), parent: key(node.parent),
        target: key(node.target), children, type: types.get(el) ?? node.type, text: changed.has(el) ? changed.get(el) : node.text,
        ...fields.get(el) });
    }) || [...appended].some(([slot, children]) => children.some((child, index) => slot.children[index] !== child)))
      fail('Правка изменила защищённый граф SIXX.');
    return key;
  }

  function nativeFragmentTarget(result, { blockId, fragmentId }) {
    const graph = result.graph;
    const block = result.blocks.find(entry => entry.sixxId === blockId);
    const fragment = block?.code.fragments?.find(entry => entry.sixxId === fragmentId);
    if (!blockId || !fragmentId || !fragment || graph.byId.get(blockId) !== block.key ||
        graph.byId.get(fragmentId) !== fragment.key || fragment.additionalPlacements?.length)
      fail('Нативный фрагмент отсутствует или неоднозначно связан с блоком SIXX.');
    return { block, fragment };
  }

  // Editing a text slot must not move an existing tag into a comment or literal.
  function tagContexts(fragment, replacements) {
    const ranges = [];
    let source = '';
    for (const [index, token] of fragment.tokens.entries()) {
      if (token.kind === 'text') source += replacements.get(index) ?? token.text;
      else {
        const marker = 'ino2ubi_native_tag';
        ranges.push([source.length, source.length + marker.length]);
        source += marker;
      }
    }
    const contexts = Array(ranges.length).fill(null);
    let index = 0;
    for (const { pos, kind, text } of root.cppLexemes(source)) {
      if (!kind) continue;
      const end = pos + text.length;
      while (ranges[index]?.[1] <= pos) index++;
      for (let next = index; ranges[next]?.[0] < end; next++) contexts[next] = kind;
    }
    return contexts;
  }

  function editNativeFragments(editor, result, edits, current, locked) {
    const changed = new Map(), fragments = new Map();
    for (const edit of edits) {
      const { block, fragment } = nativeFragmentTarget(result, edit);
      if (!current.some(entry => entry.id === block.key) || locked.has(block.key) || block.settings.isReadOnly)
        fail('Исходный блок Professional защищён от редактирования или не входит в проект.');
      const token = fragment.tokens[edit.tokenIndex];
      if (token?.kind !== 'text' || token.text === undefined || token.isComment || token.isTextConstant ||
          fragment.tokens.some(entry => entry.kind === 'text' ? entry.text === undefined :
            entry.kind !== 'tag' || !entry.tag || entry.tag.kind === 'unknown'))
        fail('Доступен только однозначный текстовый элемент нативного фрагмента.');
      if (token.text !== edit.before) fail('Исходный текст нативного элемента не совпадает с сохранённой правкой.');
      const part = editor.elements[fragment.key];
      const code = editor.field(part, 'codeText');
      const owner = editor.elements[token.key];
      const slot = editor.field(owner, 'value');
      if (attr(code, 'type') !== 'OrderedCollection' || code.children.length !== fragment.tokens.length ||
          code.children[edit.tokenIndex] !== owner || Array.from(owner.children).some(child => child.tagName !== 'sixx.object') ||
          editor.resolve(slot) !== slot || attr(slot, 'type') !== 'String' || slot.children.length || slot.textContent !== edit.before ||
          fragments.get(fragment)?.has(edit.tokenIndex))
        fail('Текстовое поле SIXX общее, повреждено или указано несколько раз.');
      let container = slot;
      const blockNode = editor.elements[block.key];
      while (container && container !== blockNode && !editor.references.get(attr(container, 'id')))
        container = container.parentElement;
      if (container !== blockNode) fail('Текстовый элемент находится в общей структуре SIXX.');
      if (!fragments.has(fragment)) fragments.set(fragment, new Map());
      fragments.get(fragment).set(edit.tokenIndex, edit.text);
      if (edit.text !== token.text) changed.set(slot, edit.text);
    }
    for (const [fragment, replacements] of fragments) {
      if (!same(tagContexts(fragment, new Map()), tagContexts(fragment, replacements)))
        fail('Правка изменила контекст нативного тега C++.');
    }
    for (const [slot, text] of changed) editor.scalar(slot, text);
    return changed;
  }

  function buildProfessional(project, inspected, selectedId) {
    const { baseline, result } = inspected;
    verifyProfessionalStructure(project, baseline);
    const original = keyedWorkspaces(baseline.blocks), current = keyedWorkspaces(project.blocks).map((node,index)=>{
      const workspace=node.workspace;
      if (!workspace.state.nativeContainerPlan?.activeGeneration) return node;
      const base=original[index].workspace;
      const board=root.ino2ubiCompat.profileForWorkspace(workspace)?.board;
      const selection=reverse.archiveGenerationConfig(project.reverseImport,node.id);
      const expected=reverse.projectActiveContainer(result,node.id,base,selection,board)?.workspace;
      // A verified active view does not change the original graph or its defaults.
      if (!expected || workspace.source!==expected.source || workspace.parsedSource!==expected.source ||
          !sameData(workspace.state,expected.state))
        fail('Активный INO изменён. Согласуйте правку с нативными фрагментами.');
      return {...node,workspace:{...workspace,source:base.source,parsedSource:base.parsedSource,state:base.state}};
    });
    const pinEdits = project.reverseImport.physicalPinEdits || [];
    const arrayEdits = project.reverseImport.specialArrayEdits || [];
    const fragmentEdits = project.reverseImport.nativeFragmentEdits || [];
    const pinMode = physicalPinArchive(result) || pinEdits.length > 0;
    const arrayMode = specialArrayArchive(result) || arrayEdits.length > 0;
    const tempMode=temporaryArchive(result);
    const readOnlyProjection = pinMode || arrayMode || tempMode || fragmentEdits.length > 0;
    if (tempMode && (pinEdits.length || arrayEdits.length || fragmentEdits.length || selectedId!==undefined))
      fail('Временные теги требуют неизменённого экспорта всего нативного контейнера.');
    const canPreserveOriginal = result.tree.shared || (selectedId === undefined && current.length === result.blocks.length);
    const preserved = () => ({ bytes: result.source.bytes.slice(), xml: result.source.xml,
      extension: result.tree.shared ? 'ubi' : 'ubl', filename: fileName(project.name),
      ...(readOnlyProjection ? { preserved: true, nativeBlocks: result.blocks } : { professional: true }),
      dependencies: [], warnings: [] });
    if (readOnlyProjection) {
      const fields = ({ name, description, en, multiple, state, source, parsedSource, adaptation }) =>
        ({ name, description, en, multiple, state, source, parsedSource, adaptation });
      if (!sameData(current.map(node => fields(node.workspace)), original.map(node => fields(node.workspace))))
        fail(tempMode ? 'Граф временных переменных доступен только для чтения.' : fragmentEdits.length ? 'Сохраните исходную реконструкцию для применения отдельных нативных правок.' :
          arrayMode ? 'Реконструкция пакета со специальными массивами доступна только для чтения.' :
          'Реконструкция пакета с физическими пинами доступна только для чтения. Разрешены отдельные правки пинов.');
      if (!pinEdits.length && !arrayEdits.length && !fragmentEdits.length && canPreserveOriginal) return preserved();
    }
    const editor = xmlEditor(result), patches = new Map();
    const scoped = project.reverseImport.scopedProfessional;
    const resourceChanges = pinEdits.length || arrayEdits.length ? editNativeParameters(editor, result, pinEdits, arrayEdits, current) : undefined;
    const blocks = new Map(result.blocks.map(block => [block.key, block]));
    const locked = new Set(containers(result.tree).filter(node => node.shared.settings.isReadOnly).flatMap(blockKeys));
    const editedGraph = resourceChanges || (fragmentEdits.length ? { changed: new Map(), appended: new Map() } : undefined);
    if (fragmentEdits.length) for (const [slot, text] of editNativeFragments(editor, result, fragmentEdits, current, locked))
      editedGraph.changed.set(slot, text);
    if (!readOnlyProjection) for (const [index, item] of current.entries()) {
      const block = blocks.get(item.id);
      patchProfessional(editor, original[index], item, block, patches, locked.has(item.id) || block.settings.isReadOnly, inspected);
    }
    for (const [slot, value] of patches) editor.scalar(slot, value);
    const modified = patches.size || editedGraph?.changed.size || editedGraph?.appended.size;
    if (!modified && canPreserveOriginal) return preserved();
    const output = modified ? serialize(editor.document) : { xml: result.source.xml, bytes: result.source.bytes.slice() };
    const checked = modified ? root.ino2ubiReverseParser.parse(output.bytes) : result;
    const allowed = new Map(editor.elements.flatMap((element, key) => patches.has(element) ? [[key, patches.get(element)]] : []));
    if (!checked.graph || !checked.tree) fail('Не удалось прочитать граф SIXX после нативной правки.');
    const checkedKey = editedGraph ? checkEditedGraph(editor, result, checked, editedGraph) : key => key;
    const checkedKeys = current.map(item => checkedKey(item.id));
    if (!recognize(checked, checkedKeys, false, scoped) &&
        !recognize(checked, blockKeys(checked.tree), false, scoped))
      fail('Проверка структуры Professional после правки завершилась ошибкой.');
    if (!editedGraph && (checked.graph.nodes.length !== result.graph.nodes.length || checked.graph.nodes.some((node, i) =>
      !same(node, allowed.has(i) ? { ...result.graph.nodes[i], text: allowed.get(i) } : result.graph.nodes[i]))))
      fail('После правок изменился защищённый граф Professional.');
    const dependencies = professionalDependencies(result).map(({ container, from, symbol, targets }) => ({
      container: checkedKey(container), from: checkedKey(from), symbol, targets: targets.map(checkedKey)
    }));
    if (!same(dependencies, professionalDependencies(checked)))
      fail('Правка изменила вызовы между контейнерами Professional.');
    if (patches.size) {
      const option = reverse.choices(checked).find(choice => same(choice.keys, current.map(item => item.id)));
      const projected = reverse.project(checked, { ...option, scopedProfessional: scoped,
        nestedProjection: project.reverseImport.nestedProjection === true,
        standaloneCodeProjection: project.reverseImport.standaloneCodeProjection === true,
        structuralCodeProjection: project.reverseImport.structuralCodeProjection === true,
        ordinaryProjectionFix: project.reverseImport.ordinaryProjectionFix === true,
        completeInoProjection: project.reverseImport.completeInoProjection === true,
        nativeUuidProjection: project.reverseImport.nativeUuidProjection === true,
        nativeOutputProjection: project.reverseImport.nativeOutputProjection === true,
        nativeStringProjection: project.reverseImport.nativeStringProjection === true,
        nativeOutputRoundtrip: project.reverseImport.nativeOutputRoundtrip === true },
        { filename: project.reverseImport.filename, core: '2.0.17' }).package;
      const leaves = keyedWorkspaces(projected.blocks);
      if (leaves.some((leaf, i) => leaf.workspace.source !== current[i].workspace.source ||
          !sameData(leaf.workspace.state.codeParts, current[i].workspace.state.codeParts)))
        fail('Повторный импорт не воспроизводит правки редактора.');
    }
    if (selectedId === undefined && current.length < result.blocks.length) selectedId = current[0].id;
    if (selectedId === undefined && result.tree.shared) selectedId = current[0].id;
    if (selectedId !== undefined) {
      const container = containers(result.tree).find(node => blockKeys(node).includes(selectedId));
      if (!container || !current.some(node => node.id === selectedId)) fail('Выберите блок Professional для экспорта .ubi.');
      const links = professionalDependencies(result).filter(link => link.container === container.key);
      if (links.length) fail('Выбранный контейнер вызывает ' + links.map(link => link.symbol + '()').join(', ') +
        ' из другого блока. Откройте полный каталог и экспортируйте пакет .ubl.');
      extractContainer(editor, container);
      const extracted = serialize(editor.document);
      const standalone = root.ino2ubiReverseParser.parse(extracted.bytes);
      const expected = blockKeys(container).map(key => result.graph.nodes[key].id);
      if (standalone.tree?.type !== 'UserCodeMultiBlockBlockLibraryElement' ||
          standalone.diagnostics.some(issue => !nativeWarning(standalone, issue)) ||
          !same(standalone.blocks.map(block => block.sixxId), expected) ||
          !verifyContainer(checked, checkedKey(container.key), standalone))
        fail('Не удалось сохранить контейнер Professional со всеми вариантами. Экспортируйте полный пакет .ubl.');
      return { ...extracted, extension: 'ubi', filename: fileName(container.name || blocks.get(selectedId).name),
        dependencies: [], warnings: expected.length > 1 ? ['В UBI сохранены все варианты выбранного контейнера.'] : [],
        professional: true, nativeGraph:true, nativeModified:Boolean(modified) };
    }
    return { ...output, extension: 'ubl', filename: fileName(project.name), dependencies: [], warnings: [], professional: true,
      nativeGraph:true,nativeModified:Boolean(modified) };
  }

  const fileName = name => String(name ?? '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '') || 'Block';

  function nativeFragmentProject(project) {
    const archive = project?.reverseImport;
    const current = inspect(archive);
    if (current?.result.format !== 'professional') fail('Для нативной правки нужен исходный блок Code Professional.');
    const reverseImport = current.baseline ? archive : { ...archive, scopedProfessional: true };
    const native = inspect(reverseImport);
    if (native.mode !== 'professional' || !native.baseline)
      fail('Для нативной правки нужен однозначно восстановленный контейнер Professional.');
    if (Array.isArray(project.blocks)) return { ...project, reverseImport };
    // An ordinary single import can become a native package without reparsing its Arduino projection.
    const [leaf] = native.baseline.blocks;
    if (!leaf?.workspace || native.baseline.blocks.length !== 1 || typeof project.source !== 'string')
      fail('Откройте полный пакет Professional для нативной правки.');
    return { ...native.baseline, reverseImport, blocks: [{ ...leaf, workspace: project }] };
  }

  function stageNativeFragmentEdits(project, edits) {
    const { nativeFragmentEdits: previous, ...archive } = project.reverseImport;
    const reverseImport = edits.length ? { ...archive, nativeFragmentEdits: edits } : archive;
    const staged = { ...project, reverseImport };
    reverse.validateArchive(reverseImport);
    const inspected = inspect(project.reverseImport);
    // Only the overlay changed. Reuse the validated graph of the same original bytes.
    cache.set(reverseImport, inspected);
    build(staged, inspected);
    return staged;
  }

  function editNativeFragment(project, { blockId, fragmentId, tokenIndex }, text) {
    const nativeProject = nativeFragmentProject(project);
    const { fragment } = nativeFragmentTarget(inspect(nativeProject.reverseImport).result, { blockId, fragmentId });
    const token = fragment.tokens[tokenIndex];
    if (!Number.isSafeInteger(tokenIndex) || tokenIndex < 0 || typeof text !== 'string' ||
        token?.kind !== 'text' || typeof token.text !== 'string')
      fail('Укажите существующий текстовый элемент нативного фрагмента.');
    const edits = (nativeProject.reverseImport.nativeFragmentEdits || []).filter(edit =>
      edit.blockId !== blockId || edit.fragmentId !== fragmentId || edit.tokenIndex !== tokenIndex);
    if (text !== token.text) edits.push({ blockId, fragmentId, tokenIndex, before: token.text, text });
    return stageNativeFragmentEdits(nativeProject, edits);
  }

  function restoreNativeFragment(project, { blockId, fragmentId }) {
    const nativeProject = nativeFragmentProject(project);
    nativeFragmentTarget(inspect(nativeProject.reverseImport).result, { blockId, fragmentId });
    const edits = (nativeProject.reverseImport.nativeFragmentEdits || []).filter(edit =>
      edit.blockId !== blockId || edit.fragmentId !== fragmentId);
    return stageNativeFragmentEdits(nativeProject, edits);
  }

  function build(project, inspected = inspect(project.reverseImport), selectedId) {
    if (project.reverseImport.nativeFragmentEdits?.length && inspected !== inspect(project.reverseImport))
      fail('Проверенный исходный граф не соответствует архиву нативной правки.');
    const { baseline, result } = inspected || {};
    if (!baseline) fail('Нужен полный, проверенный исходный каталог с его определениями, ссылками и вложениями.');
    if ((project.reverseImport.physicalPinEdits?.length || project.reverseImport.specialArrayEdits?.length ||
        project.reverseImport.nativeFragmentEdits?.length) &&
        inspected.mode !== 'professional')
      fail('Точечная правка нативных данных доступна только для проверенного Professional.');
    const blockers = remaining(project.reverseImport);
    if (blockers.length) fail(blockers[0]);
    if (inspected.mode === 'professional') return buildProfessional(project, inspected, selectedId);
    if (inspected.mode === 'opaque') {
      if (selectedId !== undefined) fail('Для отдельного блока откройте исходный каталог и выберите этот блок.');
      if (!same(packageShape(project.blocks), packageShape(baseline.blocks)) || project.name !== baseline.name ||
          project.layout !== baseline.layout || !sameData(project.shared, baseline.shared))
        fail('Состав и настройки полного каталога с FBD доступны только для чтения.');
      const fields = ({ name, description, en, multiple, state, source, parsedSource, adaptation }) =>
        ({ name, description, en, multiple, state, source, parsedSource, adaptation });
      if (!sameData(keyedWorkspaces(project.blocks).map(node => fields(node.workspace)),
          keyedWorkspaces(baseline.blocks).map(node => fields(node.workspace))))
        fail('Каталог с FBD доступен для нативного экспорта только без правок. Откройте отдельный Code-блок для редактирования.');
      return { bytes: result.source.bytes.slice(), xml: result.source.xml, extension: 'ubl', filename: fileName(project.name),
        preserved: true, nativeBlocks: result.blocks, dependencies: [], warnings: [] };
    }
    if (selectedId !== undefined) fail('Связанные блоки и вложения этого каталога сохраняются при экспорте полного пакета .ubl.');
    const basic = project.reverseImport.scopedBasic;
    const current = keyedWorkspaces(project.blocks), original = keyedWorkspaces(baseline.blocks);
    if (basic ? !same(packageShape(project.blocks), packageShape(baseline.blocks)) || project.layout !== baseline.layout :
        project.layout !== 'flat' || !same(current.map(node => node.id), original.map(node => node.id)))
      fail('Должны остаться все ' + (baseline.blocks.length === 3 ? 'три ' : '') + 'исходных блока в порядке исходного каталога.');
    rejectGenerationEdits(project.shared);
    if (keysOf(project.shared.variables).length || keysOf(project.shared.functions).length || project.shared.defines?.length)
      fail('Общая область редактора не представима в исходном каталоге UBL.');
    const fields = ({ name, description, en, multiple, state, source, parsedSource, adaptation }) =>
      ({ name, description, en, multiple, state, source, parsedSource, adaptation });
    if (basic && project.name === baseline.name &&
        current.every((node,index) => (!inspected.core || node.workspace.core === inspected.core) &&
          sameData(fields(node.workspace),fields(original[index].workspace)))) {
      return {bytes:result.source.bytes.slice(),xml:result.source.xml,nativeBlocks:result.blocks,
        checkedBlocks:original,filename:fileName(project.name),
        extension:result.tree.kind==='block'?'ubi':'ubl',dependencies:[],warnings:[]};
    }
    const editor = xmlEditor(result);
    const { elements, field, scalar, document } = editor;
    if (project.name !== baseline.name) {
      if (!result.tree.descriptor) fail('Имя этой нативной коллекции доступно только для чтения.');
      scalar(field(elements[result.tree.descriptor.key], 'name'), project.name);
    }
    for (const [index, block] of result.blocks.entries()) {
      if (basic && (!inspected.core || current[index].workspace.core === inspected.core) &&
          sameData(fields(current[index].workspace), fields(original[index].workspace))) continue;
      writeBlock(editor, block, current[index], original[index], inspected.core);
    }
    const { xml, bytes } = serialize(document);
    const checked = root.ino2ubiReverseParser.parse(bytes);
    if (!recognize(checked, checked.blocks.map(block => block.key), basic) || !same(signature(result), signature(checked)))
      fail('После правок не сохранились зависимости, идентификаторы, интерфейс или вложения исходного пакета.');
    for (const id of result.graph.byId.keys()) if (!checked.graph.byId.has(id)) fail('Утрачен исходный идентификатор SIXX ' + id + '.');
    const checkedChoice = basic ? { tree: checked.tree, keys: checked.blocks.map(block => block.key), scopedBasic: true } :
      reverse.choices(checked).find(option => option.tree === checked.tree);
    const checkedBlocks = keyedWorkspaces(reverse.project(checked, checkedChoice,
      { filename: project.reverseImport.filename, core: inspected.core || '2.0.17' }).package.blocks);
    return { bytes, xml, nativeBlocks: checked.blocks, checkedBlocks,
      filename: fileName(project.name),
      extension: checked.tree.kind === 'block' ? 'ubi' : 'ubl', dependencies: [], warnings: [],
      nativeGraph:true,nativeModified:!sameData(result.graph.nodes,checked.graph.nodes) };
  }

  // New standalone UBI, not an edit of the user's original archive. For a
  // verified header-only migration keep the entire Professional SIXX graph.
  // Other reconstructions continue through their existing export path.
  function migrateStandaloneHeaders(workspace) {
    const archive = workspace.reverseImport, adaptation = workspace.adaptation;
    if (!archive || !adaptation || archive.blockers.length || archive.files.length || archive.links.length ||
        archive.blocks.length !== 1 || archive.scopedBasic || archive.scopedProfessional ||
        archive.nativeFragmentEdits?.length || archive.physicalPinEdits?.length || archive.specialArrayEdits?.length)
      return null;
    const native = inspect(archive), result = native.result;
    if (result.format !== 'professional' || result.tree.type !== 'UserCodeMultiBlockBlockLibraryElement' ||
        result.blocks.length !== 1 || native.required || result.diagnostics.length || result.dependencies.length ||
        result.graph.nodes.some(node => root.ino2ubiPlatformDetection.isProfileField(node.name))) return null;
    const block = result.blocks[0];
    const option = reverse.choices(result).find(choice => !choice.package && same(choice.keys, [block.key]));
    if (!option || archive.blocks[0].key !== block.key) return null;
    const target = root.ino2ubiCompat.profileForCore(workspace.core);
    const origin = root.ino2ubiPlatformDetection.fromUbi(result, option);
    const supportedPair = (origin.profile?.id === 'esp8266-arduino-3.1.2' && target?.id === 'esp32-arduino-2.0.17') ||
      (origin.board === 'ESP32' && (!origin.profile || origin.profile.id === 'esp32-arduino-2.0.17') && target?.id === 'esp8266-arduino-3.1.2');
    if (!supportedPair || adaptation.targetProfile !== target.id) return null;
    const base = reverse.project(result, option, { filename: archive.filename, core: target.core }).workspace;
    if (!base || base.reverseImport.blockers.length || base.reverseImport.files.length || base.reverseImport.links.length ||
        base.source !== adaptation.before.source || workspace.parsedSource !== workspace.source) return null;
    const plan = root.ino2ubiPlatformAdaptation.plan(base.source, { board: origin.board, id: origin.profile?.id }, target);
    const directives = root.cppDirectives(base.source);
    const headerName = /^[A-Za-z0-9_.+/-]+\.h(?:pp)?$/;
    // The existing planner is the authority on which headers are compatible.
    // Admit only full, unconditional angle-bracket include substitutions.
    if (!plan.edits.length || plan.diagnostics.some(issue => issue.kind === 'manual') ||
        plan.output !== workspace.source || plan.edits.some(edit => !headerName.test(edit.before) || !headerName.test(edit.after) ||
          !directives.some(directive => directive.kind === 'include' && !directive.depth && !directive.multiline &&
            directive.position <= edit.start && directive.end >= edit.end &&
            /^\s*#\s*include\s+<[^>]+>\s*$/.test(directive.source) &&
            base.source.slice(edit.start - 1, edit.end + 1) === '<' + edit.before + '>'))) return null;
    // Header-only changes must not silently swallow editor settings or code
    // changes. Ignore only parser positions and derived raw source fields.
    function settings(ws) {
      const state = { ...ws.state };
      for (const key of ['leading_comment', 'global_section_raw', 'global_declarations_raw', 'global_includes', 'declaration_order']) delete state[key];
      state.variables = Object.fromEntries(Object.entries(state.variables || {}).map(([name, item]) => {
        const { position, ...value } = item; return [name, value];
      }));
      state.functions = Object.fromEntries(Object.entries(state.functions || {}).map(([name, item]) => {
        const { start, end, bodyOpen, position, ...value } = item; return [name, value];
      }));
      // Missing optional empty collections are equivalent after JSON restore.
      for (const key of ['visibilityGroups','physicalPins','specialArrays']) if (!state[key]?.length) delete state[key];
      return { name: ws.name, description: ws.description, en: ws.en, multiple: ws.multiple, state };
    }
    if (!sameData(settings(base), settings(adaptation.before)) || !sameData(settings(base), settings(workspace)) ||
        !sameData(adaptation.before.state.global_includes, base.state.global_includes) ||
        !sameData(workspace.state.global_includes, root.parseArduinoCode(workspace.source).global_includes)) return null;
    const editor = xmlEditor(result), changed = new Map();
    const candidates = block.code.fragments.flatMap(fragment =>
      fragment.hostSection === 'declare' && (fragment.conditionType ?? 'none') === 'none' &&
      !fragment.additionalPlacements?.length && !fragment.isNotViewInclude && fragment.tokens.length === 1 ?
      fragment.tokens.filter(token => token.kind === 'text' && !token.isComment && !token.isTextConstant &&
        /^\s*#\s*include\s+<[^>]+>\s*$/.test(token.text)) : []);
    for (const edit of plan.edits) {
      const matching = candidates.filter(token => token.text.includes('<' + edit.before + '>'));
      if (matching.length !== 1) return null;
      const token = matching[0], owner = editor.elements[token.key], slot = editor.field(owner, 'value');
      if (editor.resolve(slot) !== slot || attr(slot, 'type') !== 'String' || slot.children.length ||
          slot.textContent !== token.text || changed.has(slot))
        fail('Нельзя однозначно перенести платформенный заголовок SIXX.');
      let container = slot;
      const blockNode = editor.elements[block.key];
      while (container && container !== blockNode && !editor.references.get(attr(container, 'id'))) container = container.parentElement;
      if (container !== blockNode) fail('Платформенный заголовок находится в общей структуре SIXX.');
      const replacement = token.text.replace('<' + edit.before + '>', '<' + edit.after + '>');
      editor.scalar(slot, replacement);
      changed.set(slot, replacement);
    }
    const output = serialize(editor.document), checked = root.ino2ubiReverseParser.parse(output.bytes);
    if (checked.diagnostics.length || checked.blocks.length !== 1 || checked.format !== 'professional')
      fail('Не удалось проверить адаптированный Professional UBI.');
    checkEditedGraph(editor, result, checked, { changed, appended: new Map() });
    const nextOption = reverse.choices(checked).find(choice => !choice.package && same(choice.keys, [block.key]));
    const projected = nextOption && reverse.project(checked, nextOption, { filename: archive.filename, core: target.core }).workspace;
    if (!projected || projected.source !== workspace.source || !sameData(settings(projected), settings(workspace)) ||
        root.ino2ubiPlatformDetection.fromUbi(checked, nextOption).board !== target.board)
      fail('Повторный импорт не воспроизводит целевой код и настройки.');
    return { ...output, extension: 'ubi', filename: fileName(workspace.name), professional: true,
      nativeBlocks: checked.blocks, dependencies: [], warnings: [], nativeMigration: true };
  }

  // Commit an explicit default-value change on a verified copy of a single
  // native container. Preview configurations alone never modify the archive.
  function editStringDefault(project, blockKey, parameterKey, value) {
    return editInterface(project, blockKey, parameterKey, { defaultValue: value });
  }

  function independentStructure(archive) {
    const inspected = inspect(archive);
    if (!inspected?.baseline || !['professional', 'legacy'].includes(inspected.mode) || inspected.result.blocks.length !== 1 ||
        !['UserCodeMultiBlockBlockLibraryElement', 'BlocksLibraryElement'].includes(inspected.result.tree.type) || archive.links.length || archive.linkedScope) return null;
    const { scopes, edges } = catalogueScopes(inspected.result);
    return scopes.length === 1 && !edges.get(scopes[0].key).size ? inspected : null;
  }

  function independentInterface(archive) {
    const inspected = independentStructure(archive);
    return Boolean(inspected && !inspected.result.blocks[0].settings.isReadOnly && !inspected.result.tree.shared?.settings.isReadOnly);
  }

  function independentCopy(archive) {
    const inspected = independentStructure(archive);
    if (!inspected) return false;
    if (independentInterface(archive)) return true;
    // The direct STM32 serializer uses a read-only Professional template.
    // Detaching a new INO copy does not unlock or edit that original graph.
    const block = inspected.result.blocks[0];
    return /^INO2UBI target: STM32F103 Core 3\.0\.0 \/ STM32F103x[6BEG]\s*$/m.test(block.description?.text || '');
  }

  function completeRoleProjection(archive, workspace) {
    const inspected=inspect(archive), block=inspected?.result.blocks[0], shared=inspected?.result.tree.shared;
    return Boolean(inspected?.mode==='professional'&&independentInterface(archive)&&
      !remaining(archive).length&&!workspace.state.codeParts?.length&&!workspace.state.nativeOutputBindings?.length&&
      !Object.keys(workspace.state.commonCode||{}).length&&!shared?.code?.fragments?.length&&
      !shared?.parameters?.length&&!shared?.conditions?.length&&
      block.code.fragments.every(part=>workspace.state.nativeMainFragments?.includes(part.key)||
        // Includes are recovered separately from executable fragments.
        // An include-only fragment contains no native contact references.
        (part.section==='declare'&&!part.condition&&part.tokens.every(token=>token.kind==='text')&&
          part.text.trim().split(/\r?\n/).every(line=>/^\s*#\s*include\s+[<"][^>"]+[>"]\s*$/.test(line)&&
            workspace.source.includes(line.trim())))));
  }

  function editInterface(project, blockKey, itemKey, changes) {
    const archive = project.reverseImport, inspected = inspect(archive);
    if (!independentInterface(archive)) fail('Редактирование интерфейса доступно для отдельного независимого блока.');
    const { result, baseline } = inspected;
    const block = result.blocks.find(item => item.key === blockKey);
    if (inspected.mode === 'professional') verifyProfessionalStructure(project, baseline);
    const flatten = items => items.flatMap(item => item.kind === 'folder' ? flatten(item.items) : [item]);
    const item = [...block.inputs, ...block.outputs, ...flatten(block.parameters)].find(item => item.key === itemKey);
    if (!item) fail('Определение переменной отсутствует в нативном блоке.');
    const output = build(project, inspected);
    if (output.bytes.length !== result.source.bytes.length || output.bytes.some((byte,index)=>byte !== result.source.bytes[index])) {
      // Rebase pending verified edits in memory, then apply the requested
      // interface change against that graph. Nothing is committed on failure.
      const checked = root.ino2ubiReverseParser.parse(output.bytes);
      if (!sameData(result.graph.nodes,checked.graph.nodes)) {
        const nextBlock=checked.blocks.find(entry=>entry.sixxId===block.sixxId);
        const nextItem=nextBlock && [...nextBlock.inputs,...nextBlock.outputs,...flatten(nextBlock.parameters)]
          .find(entry=>item.sixxId!=null&&entry.sixxId===item.sixxId);
        if (!nextItem) fail('Не удалось сопоставить переменную после предыдущих правок.');
        const staged=reprojectInterface(project,checked);
        return editInterface(staged,nextBlock.key,nextItem.key,changes);
      }
    }
    const role = item.kind === 'parameter' ? 'parameter' : item.role;
    if (changes.role !== undefined && changes.role !== role) {
      const uses = parts => parts.some(part => part.operand?.target?.key === item.key || uses(part.parts || []));
      if ([...(block.conditions || []), ...(result.tree.shared?.conditions || [])].some(condition => uses(condition.parts)))
        fail('Смена роли невозможна: параметр используется в условии генерации.');
      const { role: newRole, defaultValue, ...properties } = changes;
      if (properties.type!==undefined) fail('Сначала сохраните тип отдельно от категории.');
      const converted = convertNativeRole(project, inspected, block, item, { role: newRole, defaultValue });
      if (!Object.keys(properties).length) return converted;
      const parsed = inspect(converted.reverseImport).result;
      const convertedBlock = parsed.blocks[0];
      const convertedItem = (newRole === 'input' ? convertedBlock.inputs : convertedBlock.parameters)
        .find(entry => entry.sixxId === item.sixxId);
      return editInterface(converted, convertedBlock.key, convertedItem.key, properties);
    }
    if (Object.keys(changes).every(key => key === 'role')) return project;
    const editor = xmlEditor(result), changed = new Map(), types = new Map(), fields = new Map();
    const scalar = (slot, value) => {
      const target = editor.resolve(slot);
      if (target.children.length || editor.references.get(attr(slot, 'id')))
        fail('Поле разделяется с другим объектом SIXX.');
      if (target !== slot) {
        if (!pooledScalar.test(attr(target, 'type'))) fail('Поле имеет сложную общую структуру SIXX.');
        slot.removeAttribute('sixx.idref');
        set(slot, 'type', attr(target, 'type'));
        set(slot, 'env', attr(target, 'env'));
        slot.textContent = target.textContent;
        fields.set(slot, { ref: undefined, target: undefined, env: attr(target, 'env'), type: attr(target, 'type') });
      }
      if (typeof value === 'boolean') {
        editor.scalar(slot, value, ['True', 'False']);
        types.set(slot, value ? 'True' : 'False');
        if (fields.has(slot)) fields.get(slot).type = value ? 'True' : 'False';
      } else {
        editor.scalar(slot, value, ['String', 'SmallInteger', 'LargePositiveInteger', 'LargeNegativeInteger', 'Float', 'Double']);
        changed.set(slot, String(value));
      }
    };
    const text = (slot, value) => {
      if (attr(editor.resolve(slot), 'type') === 'String') return scalar(slot, value);
      if (editor.resolve(slot) !== slot) fail('Форматированный текст разделяется с другим определением SIXX.');
      editor.text(slot, value);
      for (const child of slot.getElementsByTagName('sixx.object')) {
        const index = editor.elements.indexOf(child);
        if (index >= 0 && !child.children.length && child.textContent !== result.graph.nodes[index].text)
          changed.set(child, child.textContent);
      }
    };
    const node = editor.elements[item.key];
    if (changes.name !== undefined) {
      if (inspected.mode !== 'professional' || !changes.name.trim() ||
          [...block.inputs, ...block.outputs, ...flatten(block.parameters), ...flatten(result.tree.shared.parameters)]
            .some(entry => entry.key !== item.key && entry.name === changes.name))
        fail('Имя нативной переменной должно быть непустым и уникальным.');
      scalar(editor.field(node, 'name'), changes.name);
    }
    if (changes.type !== undefined) {
      const nativeType = [...reverse.nativeTypes()].find(([, cpp]) => cpp === changes.type)?.[0];
      const oldType = item.dataType?.type;
      const newType = nativeType && nativeType + (inspected.mode === 'professional' ? ' class' : '');
      if (!newType) fail('Этот тип не поддерживается нативным редактором.');
      const uses = parts => parts.some(part => part.operand?.target?.key === item.key || uses(part.parts || []));
      if ([...(block.conditions || []), ...(result.tree.shared?.conditions || [])].some(condition => uses(condition.parts)))
        fail('Тип параметра связан с условием генерации.');
      if (oldType !== newType) {
        if (item.hasVariable === false)
          fail('Тип этого определения связан с формой параметра или нативным выражением.');
        if (role === 'parameter') {
          const integral = /^(?:Byte|Integer|Long|UnsignedLong)DataType(?: class)?$/;
          if (!integral.test(oldType) || !integral.test(newType) || item.form && item.form.kind !== 'input')
            fail('Новая форма или тип параметра требуют перестройки нативного значения.');
          const workspace = keyedWorkspaces(baseline.blocks)[0].workspace;
          const symbol = [...reverse.originalNames(result, blockKey, false, archive.physicalPinProjection === true, true)]
            .find(([, key]) => key === itemKey)?.[0];
          const info = workspace.state.variables[symbol];
          for (const value of [changes.defaultValue ?? info.default, info.minimumValue, info.maximumValue].filter(value => value != null))
            parameterValue(item.name, { ...info, type: changes.type }, value);
        }
        const slot = editor.field(node, 'type');
        const target = result.graph.nodes.find(entry => entry.type === newType && entry.id !== undefined);
        if (attr(slot, 'idref') !== null && target) {
          set(slot, 'idref', target.id);
          fields.set(slot, { ref: target.id, target: target.key });
        } else if (inspected.mode === 'legacy' && editor.resolve(slot) === slot && !slot.children.length && !editor.references.get(attr(slot, 'id'))) {
          set(slot, 'type', newType);
          types.set(slot, newType);
        } else fail('Тип нельзя изменить без перестройки общей структуры SIXX.');
      }
    }
    if (changes.alias !== undefined) {
      if (!changes.alias.trim() && role === 'parameter') fail('Имя параметра не может быть пустым.');
      if (inspected.mode === 'legacy' && changes.alias !== item.name) {
        const name = changes.alias;
        const workspace = keyedWorkspaces(baseline.blocks)[0].workspace;
        if (!/^[A-Za-z_]\w*$/.test(name) || !/^[A-Za-z_]\w*$/.test(item.name) ||
            root.cppTokens(workspace.source).some(token => token.text === name))
          fail('Новое имя Basic должно быть свободным идентификатором C++.');
        const rename = (source, formalNames = []) => {
          const bindings = root.cppLocalBindings(source, new Set([item.name]), new Set(formalNames));
          const tokens = root.cppTokens(source);
          let next = source;
          for (let index = tokens.length - 1; index >= 0; index--) {
            const token = tokens[index];
            if (token.text === item.name && !bindings.binding(item.name, token.pos) &&
                !['.', '->', '::'].includes(tokens[index - 1]?.text))
              next = next.slice(0, token.pos) + name + next.slice(token.pos + item.name.length);
          }
          return next;
        };
        if (block.code.declarations.some(part => root.cppTokens(part.text || '').some(token => token.text === item.name)))
          fail('Имя Basic используется в нативном глобальном объявлении.');
        for (const part of ['setup', 'loop']) {
          const source = block.code[part]?.text || '', renamed = rename(source);
          if (source !== renamed) text(editor.field(editor.resolve(editor.field(editor.elements[block.key], part + 'CodePart')), 'code'), renamed);
        }
        for (const fn of block.code.functions) {
          const source = fn.body?.text || '', renamed = rename(source, fn.arguments.map(arg => arg.name));
          if (source !== renamed) text(editor.field(editor.elements[fn.key], 'functionBody'), renamed);
        }
        scalar(editor.field(node, 'name'), name);
      } else if (inspected.mode === 'professional') {
        if (role === 'parameter' && [...block.inputs, ...block.outputs, ...flatten(block.parameters), ...flatten(result.tree.shared.parameters)]
          .some(entry => entry.key !== item.key && entry.name === changes.alias)) fail('Имя параметра уже используется.');
        scalar(editor.field(node, role === 'parameter' ? 'name' : 'label'), changes.alias);
      }
    }
    if (changes.description !== undefined) {
      const owner = inspected.mode === 'legacy' ? editor.elements[item.adapter.key] : node;
      if (inspected.mode === 'professional' && role !== 'parameter') fail('У контакта Professional отсутствует поле описания.');
      text(editor.field(owner, inspected.mode === 'legacy' ? 'comment' : 'description'), changes.description);
      if (inspected.mode === 'legacy' && role === 'parameter') text(editor.field(node, 'comment'), changes.description);
    }
    if (changes.defaultValue !== undefined) {
      if (role !== 'parameter') fail('Значение по умолчанию доступно для параметра.');
      const workspace = keyedWorkspaces(baseline.blocks)[0].workspace;
      if (inspected.mode === 'legacy') {
        const symbol = [...reverse.originalNames(result, blockKey, false, false, true)].find(([, key]) => key === itemKey)?.[0];
        const info = workspace.state.variables[symbol];
        const value = parameterValue(item.name, info, changes.defaultValue);
        if (item.bounds?.hasLower && Number(value) < Number(item.bounds.lower) ||
            item.bounds?.hasUpper && Number(value) > Number(item.bounds.upper)) fail('Значение выходит за границы параметра.');
        scalar(editor.field(node, info.type === 'String' ? 'stringDefaultValue' : info.type === 'bool' ? 'booleanDefaultValue' : 'numberDefaultValue'), value);
      } else {
        const preview = reverse.generationPreview(result, blockKey, workspace, {}, undefined,
          archive.physicalPinProjection === true, true, archive.nativeUuidProjection === true,
          archive.nativeOutputProjection === true, archive.nativeStringProjection === true);
        const parameter = preview?.parameters.find(entry => entry.key === itemKey);
        if (!parameter || !reverse.generationPreviewValueValid(parameter, changes.defaultValue))
          fail('Недопустимое значение параметра «' + item.name + '».');
        const form = item.form;
        const value = changes.defaultValue;
        if (form.kind === 'input') scalar(editor.field(editor.elements[form.key], 'defaultValue'),
          parameter.type === 'BooleanDataType' ? String(value) === 'true' : value);
        else if (form.kind === 'checkbox') scalar(editor.field(editor.elements[form.key], 'isEnabledByDefault'), String(value) === 'true');
        else if (['radio', 'select'].includes(form.kind)) {
          for (const choices of [form.choices, form.booleanChoices].filter(list => list.some(choice => choice.isDefault || choice.text)))
            for (const choice of choices) {
              const selected = String(choice.value) === String(value);
              if (selected !== choice.isDefault) scalar(editor.field(editor.elements[choice.key], 'isDefault'), selected);
            }
        } else fail('Форма параметра недоступна для изменения.');
      }
    }
    const checked = root.ino2ubiReverseParser.parse(serialize(editor.document).bytes);
    if (!checked.graph || checked.diagnostics.some(issue => !nativeWarning(checked, issue))) fail('Повреждён граф после правки.');
    checkEditedGraph(editor, result, checked, {changed, types, fields, appended:new Map()});
    return reprojectInterface(project, checked, itemKey);
  }

  function convertNativeRole(project, inspected, block, item, changes) {
    const { result } = inspected;
    const basic = inspected.mode === 'legacy';
    const from = item.role || (item.kind === 'parameter' ? 'parameter' : undefined);
    const to = changes.role;
    if (!['input', 'parameter'].includes(from) || !['input', 'parameter'].includes(to) ||
        item.isNot || item.hasVariable === false || (!basic && from === 'parameter' &&
          (item.scope !== 'instance' || item.isInsertWithoutBrackets || !['input', 'checkbox', 'radio', 'select'].includes(item.form?.kind))))
      fail('Смена роли этого определения нарушает нативные свойства или связь.');
    const editor = xmlEditor(result);
    const { document, elements, field, resolve, scalar } = editor;
    const object = elements[item.key];
    const workspace = keyedWorkspaces(project.blocks)[0].workspace;
    const names = reverse.originalNames(result, block.key, false, project.reverseImport.physicalPinProjection === true, true);
    const symbol = [...names].find(([, key]) => key === item.key)?.[0];
    const info = workspace.state.variables[symbol];
    if (!info) fail('Не удалось сопоставить определение переменной.');
    const completeNative=completeRoleProjection(project.reverseImport,workspace);
    const eligibility=root.ino2ubiVariableRoles.analyzeEditable(workspace.source,workspace.state,symbol,{
      mode:basic?'basic':'professional',completeNative,manualNative:true
    }).result.variables.find(entry=>entry.scope==='global'&&entry.name===symbol)?.categories[to];
    if (!eligibility?.allowed) fail(eligibility?.reasons.join(' ')||'Категория нативной переменной не подтверждена анализом.');
    if (block.outputs.some(output => output.hasVariable === false && output.code?.some(token => token.tag?.target?.key === item.key)))
      fail('Смена роли нарушает нативную привязку выхода по выражению.');
    if (from === 'parameter' && reverse.nativeConstantParameter(workspace.state, symbol))
      fail('Параметр используется как константа размера массива или аргумент шаблона.');
    if (to === 'parameter') {
      const sources = [workspace.source, ...(workspace.state.codeParts || []).map(part => part.source)];
      const writes = new Set(['=', '+=', '-=', '*=', '/=', '%=', '++', '--', '|=', '&=', '^=', '<<=', '>>=']);
      if (sources.some(source => { const tokens = root.cppTokens(source); return tokens.some((token, index) =>
        token.text === symbol && (writes.has(tokens[index + 1]?.text) || ['++', '--'].includes(tokens[index - 1]?.text))); }))
        fail('В нативном коде есть запись во вход. Параметр должен оставаться константой.');
    }
    const value = to === 'parameter' ? parameterValue(item.name, info, changes.defaultValue ?? info.default ??
      (info.type === 'String' ? '' : info.type === 'bool' ? 'false' : '0')) : undefined;
    const add = (parent, name, type, text = '') => {
      const node = document.createElement('sixx.object');
      if (name) set(node, 'name', name);
      set(node, 'type', type);
      set(node, 'env', /^(?:User|Universal)/.test(type) ? 'Arduino' : 'Core');
      node.textContent = String(text);
      parent.appendChild(node);
      return node;
    };
    const reference = (parent, name, id) => {
      const node = document.createElement('sixx.object');
      if (name) set(node, 'name', name);
      set(node, 'idref', id);
      parent.appendChild(node);
      return node;
    };
    // A definition can be serialized inside a reference-bearing field. Move its
    // actual object to an existing reference before removing the role field.
    const referencesOutside = (node, scope) => {
      const id = attr(node, 'id');
      return id === null ? [] : Array.from(document.getElementsByTagName('sixx.object')).filter(entry =>
        attr(entry, 'idref') === id && !scope.contains(entry));
    };
    const relocate = (node, replacement) => {
      node.removeAttribute('sixx.name');
      if (attr(replacement, 'name') !== null) set(node, 'name', attr(replacement, 'name'));
      replacement.replaceWith(node);
    };
    const remove = slot => {
      const refs = referencesOutside(slot, slot);
      if (refs.length) {
        relocate(slot, refs[0]);
      } else {
        for (const child of Array.from(slot.getElementsByTagName('sixx.object'))) {
          const external = referencesOutside(child, slot);
          if (!external.length) continue;
          // FLProg can intern integer defaults and choice values in the same
          // SIXX object. Retain that immutable value at a surviving choice;
          // the role-specific form itself can then be removed safely.
          if (!basic && attr(slot, 'type') === 'UserCodeMultiBlockInputFieldParametrSpecies' &&
              child.parentElement === slot && attr(child, 'name') === 'defaultValue' &&
              attr(child, 'type') === 'SmallInteger' && attr(child, 'env') === 'Core' && !child.children.length &&
              external.every(entry => !object.contains(entry) && attr(entry, 'name') === 'value' &&
                attr(entry.parentElement, 'type') === 'UserCodeMultiBlockComboBoxParametrSpeciesChoice')) {
            relocate(child, external[0]);
          } else fail('Смена роли затрагивает общее нативное определение.');
        }
        slot.remove();
      }
    };
    const defaultType = info.type === 'String' || !basic && info.type === 'char' ? 'String' : info.type === 'bool' ? (value ? 'True' : 'False') :
      info.type === 'float' || info.type === 'double' ? 'Float' : 'SmallInteger';
    const defaultText = to === 'parameter' && !basic && info.type === 'char' ? root.ino2ubiProfessional.serializeCharParameter(item.name,value) : typeof value === 'boolean' ? '' : value;
    if (basic) {
      const blockNode = elements[block.key];
      const adapter = elements[item.adapter.key];
      if (to === 'parameter') {
        remove(field(object, 'block'));
        remove(field(object, 'isInput'));
        remove(field(object, 'isNot'));
        set(object, 'type', 'UserBlockParametr');
        add(object, 'hasDefaultValue', 'True');
        add(object, info.type === 'String' ? 'stringDefaultValue' : info.type === 'bool' ? 'booleanDefaultValue' : 'numberDefaultValue', defaultType, defaultText);
        add(object, 'hasUpRange', 'False');
        add(object, 'hasDownRange', 'False');
        add(object, 'comment', 'String', item.adapter.comment?.text || '');
        field(blockNode, 'parametrs').appendChild(adapter);
      } else {
        if (item.pasteWithoutBrackets)
          fail('Смена роли нарушает ограничения исходного параметра Basic.');
        for (const slot of Array.from(object.children)) if (['hasDefaultValue','numberDefaultValue','booleanDefaultValue',
          'stringDefaultValue','hasUpRange','hasDownRange','upRangeValue','downRangeValue','comment','currentValue','pasteWithoutBrackets'].includes(attr(slot,'name'))) remove(slot);
        set(object, 'type', 'UniversalBlockInputOutput');
        reference(object, 'block', block.sixxId);
        add(object, 'isInput', 'True');
        add(object, 'isNot', 'False');
        field(blockNode, 'inputs').appendChild(adapter);
      }
    } else {
      const blockNode = elements[block.key];
      const library = role => resolve(field(blockNode, role === 'input' ? 'inputsLibrary' : 'instanceParametrsLibrary'));
      const oldItems = resolve(field(library(from), 'items')), newItems = resolve(field(library(to), 'items'));
      const membership = Array.from(oldItems.children).find(slot => resolve(slot) === object);
      if (!membership) fail('Переменная находится в общей или вложенной библиотеке.');
      const tags = result.graph.nodes.filter(node => /UserCodeMultiBlockUseInCode(?:InputOutput|StandartParametr)Tag$/.test(node.type || '') &&
        node.children.some(key => { const child = result.graph.nodes[key]; return child.name === 'object' && (child.target ?? child.key) === item.key; }));
      if (tags.some(tag => !tag.id)) fail('Тег нативного кода не имеет устойчивого идентификатора.');
      if (to === 'parameter') {
        remove(field(object, 'isInput'));
        remove(field(object, 'hasVariable'));
        remove(field(object, 'useInCodeTags'));
        remove(field(object, 'label'));
        set(object, 'type', 'UserCodeMultiBlockStandartParametr');
        add(object, 'description', 'String');
        const form = add(object, 'parametrSpecies', info.type === 'bool' ?
          'UserCodeMultiBlockCheckBoxParametrSpecies' : 'UserCodeMultiBlockInputFieldParametrSpecies');
        const logicalIds = new Set(result.graph.nodes.filter(entry => entry.name === 'id').map(entry => entry.text));
        let logicalId = 1;
        while (logicalIds.has(String(logicalId))) logicalId++;
        add(form, 'id', 'SmallInteger', logicalId);
        add(form, info.type === 'bool' ? 'isEnabledByDefault' : 'defaultValue', defaultType, defaultText);
        if (info.type === 'bool') add(form, 'text', 'String');
        add(object, 'isInsertWithoutBrackets', 'False');
      } else {
        remove(field(object, 'description'));
        remove(field(object, 'parametrSpecies'));
        remove(field(object, 'isInsertWithoutBrackets'));
        set(object, 'type', 'UserCodeMultiBlockInputOutput');
        add(object, 'isInput', 'True');
        add(object, 'hasVariable', 'True');
        const tagList = add(object, 'useInCodeTags', 'OrderedCollection');
        for (const tag of tags) reference(tagList, null, tag.id);
        add(object, 'label', 'String', changes.alias ?? item.name);
        if (!Array.from(object.children).some(slot => attr(slot,'name') === 'conditionIsAvalible')) add(object, 'conditionIsAvalible', 'True');
      }
      for (const tag of tags) set(elements[tag.key], 'type', to === 'input' ?
        'UserCodeMultiBlockUseInCodeInputOutputTag' : 'UserCodeMultiBlockUseInCodeStandartParametrTag');
      newItems.appendChild(membership);
    }
    const checked = root.ino2ubiReverseParser.parse(serialize(document).bytes);
    const nextBlock = checked.blocks[0];
    const edited = (to === 'input' ? nextBlock?.inputs : nextBlock?.parameters)?.find(entry => entry.sixxId === item.sixxId);
    if (!edited || checked.diagnostics.some(issue => !nativeWarning(checked, issue)) ||
        nextBlock.sixxId !== block.sixxId || !same(edited.logicalId?.value, item.logicalId?.value) ||
        !same(edited.dataType?.type, item.dataType?.type) || checked.dependencies.length !== result.dependencies.length)
      fail('Не удалось подтвердить нативную структуру после смены роли.');
    const stable = value => JSON.stringify(value, (key, entry) => ['key', 'path'].includes(key) ? undefined : entry);
    if (!basic) {
      // Folder keys are positions in the parsed XML, not persistent IDs.
      // Compare the same surviving folder objects at their new positions.
      const positions = new Map(Array.from(document.getElementsByTagName('sixx.object')).map((node, index) => [node, index]));
      const conditions = (context, remap = key => key) => stable(context.conditions.map(condition => ({
        ...condition, folders: condition.folders?.map(remap)
      })));
      const remapFolder = key => positions.get(elements[key]);
      if (conditions(block, remapFolder) !== conditions(nextBlock) ||
          conditions(result.tree.shared, remapFolder) !== conditions(checked.tree.shared))
        fail('После смены роли изменились условия генерации.');
      const code = context => context.code.fragments.map(fragment => ({
        id: fragment.sixxId, condition: fragment.condition?.sixxId,
        tokens: fragment.tokens.map(token => token.kind === 'tag' && token.tag?.target?.sixxId === item.sixxId ?
          [token.tag.sixxId, token.tag.target.sixxId] : stable(token))
      }));
      if (!same(code(block), code(nextBlock)) || !same(code(result.tree.shared), code(checked.tree.shared)))
        fail('После смены роли изменились нативные выражения.');
    } else if (stable(block.code) !== stable(nextBlock.code)) fail('После смены роли изменился исходный код Basic.');
    const staged=reprojectInterface(project, checked, item.key);
    const nextWorkspace=keyedWorkspaces(staged.blocks)[0].workspace;
    const nextNames=reverse.originalNames(checked,nextBlock.key,false,staged.reverseImport.physicalPinProjection===true,true);
    const nextSymbol=[...nextNames].find(([,key])=>key===edited.key)?.[0];
    const confirmed=root.ino2ubiVariableRoles.analyzeEditable(nextWorkspace.source,nextWorkspace.state,nextSymbol,{
      mode:basic?'basic':'professional',completeNative:completeRoleProjection(staged.reverseImport,nextWorkspace),manualNative:true
    }).result.variables.find(entry=>entry.scope==='global'&&entry.name===nextSymbol)?.categories[to];
    if (!confirmed?.allowed) fail(confirmed?.reasons.join(' ')||'Повторный анализ нативной переменной не подтвердил категорию.');
    return staged;
  }

  function reprojectInterface(project, checked, itemKey) {
    const archive = project.reverseImport;
    const option = reverse.choices(checked).find(choice => choice.keys.length === 1);
    if (!option) fail('Не удалось восстановить выбранный блок.');
    const workspace = keyedWorkspaces(project.blocks)[0].workspace;
    const next = reverse.project(checked, {...option, package:true, scopedBasic:archive.scopedBasic, scopedProfessional:archive.scopedProfessional,
      activeNativeProjection:archive.activeNativeProjection===true},
      {filename:archive.filename, core:workspace.core, physicalPinProjection:archive.physicalPinProjection === true,
        specialArrayProjection:archive.specialArrayProjection === true}).package;
    if (!next || !inspect(next.reverseImport).baseline) fail('Не удалось проверить изменённый проект.');
    const previous = inspect(archive).result;
    if (sameData(previous.graph.nodes,checked.graph.nodes)) return project;
    next.exportIdentity = project.exportIdentity || newExportIdentity(previous,archive.exportReserved);
    if (archive.exportReserved) next.reverseImport.exportReserved = archive.exportReserved;
    const remap = key => checked.graph.byId.get(previous.graph.nodes[key]?.id);
    next.reverseImport.generationPreviewConfig = (archive.generationPreviewConfig || []).flatMap(entry => {
      if (entry.parameterKey === itemKey) return [];
      const blockKey = remap(entry.blockKey), parameterKey = remap(entry.parameterKey);
      return blockKey === undefined || parameterKey === undefined ? [] : [{ ...entry, blockKey, parameterKey }];
    });
    for (const node of keyedWorkspaces(next.blocks)) if (node.workspace.state.nativeContainerPlan?.activeGeneration) {
      const board=root.ino2ubiCompat.profileForWorkspace(node.workspace)?.board;
      const projection=reverse.projectActiveContainer(checked,node.id,node.workspace,
        reverse.archiveGenerationConfig(next.reverseImport,node.id),board);
      if (projection?.workspace) node.workspace=projection.workspace;
    }
    return next;
  }

  root.ino2ubiNativePackage = Object.freeze({ recognize, protectedProfessional, professionalDependencies, nativeWarning, physicalPinArchive, temporaryArchive,
    specialArrayArchive, editNativeFragment, restoreNativeFragment,
    inspect, remaining, build, editStringDefault, independentInterface, independentCopy, completeRoleProjection, editInterface, migrateStandaloneHeaders, verifyProfessionalStructure, warningOptions, legacyParameterTypes, catalogueScopes, isolate,
    newExportIdentity, restoreExportIdentity, independentExport, unchangedStandalone });
})(window);
