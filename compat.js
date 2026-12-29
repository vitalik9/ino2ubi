/* Import/export compatibility for original ino2ubi and FLProg 8.
 * No server, no project-specific conversion layers: JSON is an editable save format,
 * original .ino/.txt inputs remain the source of truth.
 */
(function (root) {
  'use strict';
  const sourceExtensions = /\.(ino|txt|cpp|c|hpp|h)$/i;
  const record = value => value && typeof value === 'object' && !Array.isArray(value);
  const stm32 = ARDUINO_PROFILES.find(profile => profile.board === 'STM32F103');
  const stm32Profiles = new Map(STM32F103_GROUPS.map(controllerGroup =>
    [controllerGroup, Object.freeze({ ...stm32, controllerGroup })]));
  const withGroup = (profile, group = DEFAULT_STM32F103_GROUP) => profile === stm32 ? stm32Profiles.get(group) : profile;
  const profileForCore = (core, group) => withGroup(ARDUINO_PROFILES.find(profile => profile.core === core), group);
  const profileForId = (id, group) => withGroup(ARDUINO_PROFILES.find(profile => profile.id === id), group);
  const profileForWorkspace = settings => profileForCore(settings?.core, settings?.controllerGroup);
  function targetGroupSettings(profile) {
    return profile?.board === 'STM32F103' ? { controllerGroup: profile.controllerGroup } : {};
  }
  const defaultProfile = () => profileForCore(DEFAULT_ARDUINO_CORE);

  function sourcePlatformSettings(settings) {
    const profile = profileForId(settings?.sourceProfile);
    const board = settings?.sourcePlatform ?? profile?.board;
    if (!ARDUINO_PROFILES.some(candidate => candidate.board === board)) return {};
    return { sourcePlatform: board, ...(profile?.board === board && { sourceProfile: profile.id }),
      ...(board === 'STM32F103' && STM32F103_GROUPS.includes(settings?.sourceControllerGroup) &&
        { sourceControllerGroup: settings.sourceControllerGroup }) };
  }

  function validateProjectState(parsed) {
    const validEditorEntry = info => record(info) && ['name', 'type', 'role', 'alias', 'default', 'value', 'body', 'params', 'return_type']
      .every(field => info[field] == null || ['string', 'number', 'boolean'].includes(typeof info[field]));
    if (!record(parsed) || !record(parsed.variables) || !record(parsed.functions) || !Array.isArray(parsed.defines) ||
        ![...Object.values(parsed.variables), ...Object.values(parsed.functions), ...parsed.defines].every(validEditorEntry))
      throw new Error('В файле проекта повреждены данные о переменных, функциях или #define.');
    for (const field of ['conditions', 'codeParts', 'visibilityGroups']) {
      if (parsed[field] !== undefined && (!Array.isArray(parsed[field]) || !parsed[field].every(info => record(info) && typeof info.name === 'string')))
        throw new Error('В файле проекта повреждены настройки ' + field + '.');
    }
    if (parsed.commonCode !== undefined && !record(parsed.commonCode))
      throw new Error('В файле проекта повреждены настройки общего кода.');
    if (parsed.physicalPins !== undefined) root.ino2ubiProfessional.validatePhysicalPins(parsed.physicalPins);
    if (parsed.specialArrays !== undefined) root.ino2ubiProfessional.validateSpecialArrays(parsed.specialArrays);
  }

  function readText(bytes) {
    if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe)
      return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff)
      return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)
      return new TextDecoder('utf-8').decode(bytes.subarray(3));
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch (_) { return new TextDecoder('windows-1251').decode(bytes); }
  }

  function openSourceFile(filename, bytes) {
    const name = String(filename || '');
    const text = readText(bytes);
    if (/\.ubi$|\.ubl$/i.test(name))
      throw new Error('Файл .ubi/.ubl является блоком FLProg, а не исходным кодом; загрузите .ino/.txt или проект .i2u.json.');
    if (/\.json$/i.test(name)) {
      let data;
      try { data = JSON.parse(text); }
      catch (_) { throw new Error('Неверный JSON-файл проекта.'); }
      if (!data || data.format !== 'ino2ubi-project-v1' || typeof data.code !== 'string' ||
          !data.parsed || typeof data.parsed !== 'object' || Array.isArray(data.parsed))
        throw new Error('Это не проект ino2ubi (.i2u.json).');
      validateProjectState(data.parsed);
      const parsedSource = Object.hasOwn(data, 'parsedSource') ? data.parsedSource : data.code;
      if (parsedSource !== null && typeof parsedSource !== 'string')
        throw new Error('В файле проекта повреждён последний разобранный скетч.');
      return { kind: 'project', code: data.code, parsedSource, settings: data.settings || {}, parsed: data.parsed,
        ...(data.reverseImport === undefined ? {} : { reverseImport: data.reverseImport }),
        ...(data.adaptation === undefined ? {} : { adaptation: data.adaptation }),
        ...(data.exportIdentity === undefined ? {} : { exportIdentity: data.exportIdentity }),
        ...(data.package === undefined ? {} : { package: data.package }) };
    }
    if (!sourceExtensions.test(name)) throw new Error('Поддерживаются .ino, .txt, .cpp, .c, .h, .hpp и .i2u.json.');
    if (/\x00/.test(text)) throw new Error('Исходный файл содержит двоичные данные.');
    return { kind: 'code', code: text, name: name.replace(/\.(ino|txt|cpp|c|hpp|h)$/i, '') };
  }

  // Single place that interprets saved settings (used by the UI when a project is opened).
  // A project saved before the multi-instance option existed has no field: it means "unchecked" (single instance).
  // The native Basic/Professional formats have no confirmed F103 CPU class.
  // Store the selected target as human-readable provenance in the native description.
  function targetDescription(description, profile) {
    if (profile?.board !== 'STM32F103') return description;
    const text=String(description||'').replace(/^INO2UBI target: STM32F103 Core 3\.0\.0 \/ STM32F103x[6BEG]\s*$/gm,'').trimEnd();
    return (text ? text+'\n' : '')+'INO2UBI target: STM32F103 Core 3.0.0 / '+profile.controllerGroup;
  }

  function restoreSettings(settings) {
    const s = settings || {};
    const base = profileForId(s.targetProfile) || defaultProfile();
    const profile = profileForId(base.id, s.controllerGroup);
    if (!profile) throw new Error('Недопустимая группа контроллера STM32F103.');
    return {
      blockName: String(s.blockName || ''),
      blockDescription: String(s.blockDescription || ''),
      enableInput: s.enableInput === true,
      allowMultipleInstances: s.allowMultipleInstances === true,
      exportMode: profile.board === "STM32F103" && s.exportMode === "basic" ? "basic" : "professional",
      ...sourcePlatformSettings(s),
      targetProfile: profile.id, ...targetGroupSettings(profile)
    };
  }

  function makeProject(code, parsed, settings) {
    const base = profileForId(settings.targetProfile) || defaultProfile();
    const profile = profileForId(base.id, settings.controllerGroup);
    if (!profile) throw new Error('Недопустимая группа контроллера STM32F103.');
    return {
      format: 'ino2ubi-project-v1',
      version: 1,
      code: String(code),
      parsed: JSON.parse(JSON.stringify(parsed)),
      ...(settings.parsedSource !== undefined && settings.parsedSource !== code ? { parsedSource: settings.parsedSource } : {}),
      settings: { blockName: String(settings.blockName || ''),
        blockDescription: String(settings.blockDescription || ''),
        enableInput: !!settings.enableInput, allowMultipleInstances: settings.allowMultipleInstances === true, remoteXYEepromOffset: settings.remoteXYEepromOffset || '0',
        ...(typeof settings.remoteXYBidirectional === 'boolean' ? { remoteXYBidirectional: settings.remoteXYBidirectional } : {}),
        ...(Number.isInteger(settings.activeBlockId) ? { activeBlockId: settings.activeBlockId } : {}),
        ...sourcePlatformSettings(settings),
        exportMode: settings.exportMode || 'professional', professionalHeader: settings.professionalHeader || '', professionalHeaderFilename: settings.professionalHeaderFilename || '', targetProfile: profile.id, ...targetGroupSettings(profile) }
    };
  }

  function inspectGeneratedXml(xml) {
    const ids = new Set(), duplicates = [], missing = [];
    for (const m of xml.matchAll(/\bsixx\.id="(\d+)"/g)) {
      if (ids.has(m[1])) duplicates.push(m[1]);
      ids.add(m[1]);
    }
    for (const m of xml.matchAll(/\bsixx\.idref="(\d+)"/g))
      if (!ids.has(m[1])) missing.push(m[1]);
    return { valid: duplicates.length === 0 && missing.length === 0,
      duplicates: [...new Set(duplicates)], missing: [...new Set(missing)], objects: ids.size };
  }

  // Code Professional keeps ordinary macros in C++ with instance-scoped names.
  // Prove a positive integral array extent without changing the original tokens.
  function arrayExtent(raw, defines = [], parameterExtents = new Map()) {
    let value = raw.trim();
    if (/^[A-Za-z_]\w*$/.test(value)) {
      if (parameterExtents.has(value)) return parameterExtents.get(value);
      const matches = defines.filter(define => define.name === value);
      if (matches.length !== 1 || matches[0].role === 'parameter') return null;
      const define = matches[0];
      const macro = define.raw ? cppMacroDefinition(define.raw) : define;
      if (!macro || macro.name !== value || macro.parameters) return null;
      value = String(macro.value ?? '').trim();
    }
    // Redundant grouping around one token does not introduce other operands.
    while (value.startsWith('(') && value.endsWith(')')) value = value.slice(1, -1).trim();
    try {
      const size = root.ino2ubiNumberLiterals.parseInteger(value);
      return size > 0n && size <= 0xffffffffn ? size : null;
    } catch (_) { return null; }
  }

  function isolatedStaticName(declaration, defines) {
    const rawArray = cppInferredRawCharArray(declaration) || cppStringPointerArray(declaration);
    if (rawArray) return rawArray;
    const match = /^\s*static\s+(?:(?:const|volatile)\s+)*(?:bool|boolean|byte|char|short|int|long|float|double|u?int(?:8|16|32)_t|unsigned\s+(?:char|short|int|long))\s+([A-Za-z_]\w*)\s*(?:\[([^\]]*)\]\s*)?(?:=\s*[^;]+|\{[^;]*\})?;\s*$/.exec(maskNonCode(declaration));
    return match && (match[2] === undefined || arrayExtent(match[2], defines) !== null) ? match[1] : null;
  }

  function effectiveArrayDefines(source, parsed) {
    const defines = parsed?.defines || [];
    if (!defines.some(define => define.raw)) return defines;
    // Professional prefers the current source over the saved raw directive.
    const sourceDefines = new Map(cppDirectives(source).filter(d => d.kind === 'define' && !d.depth)
      .map(d => [cppMacroDefinition(d.raw)?.name, d.raw]));
    return defines.map(define => define.raw && sourceDefines.has(define.name) ?
      { ...define, raw: sourceDefines.get(define.name) } : define);
  }
  // Only count unambiguous scalar literal initializers. Macro expansion,
  // aggregate elements, strings and complex expressions need a compiler.
  function literalArrayOverflow(declaration, defines, parameterExtents) {
    const m = /^\s*(?:(?:static|const|volatile)\s+)*(?:bool|boolean|byte|char|short|int|long|unsigned\s+long|float|double|u?int(?:8|16|32)_t)\s+([A-Za-z_]\w*)\s*\[([^\]]+)\]\s*=?\s*\{([\s\S]*)\}\s*;\s*$/.exec(declaration);
    if (!m) return null;
    const size = arrayExtent(m[2], defines, parameterExtents);
    if (size === null) return null;
    const elements = splitTopLevel(m[3], ',');
    if (!elements.every(element => /^(?:true|false|'(?:\\.|[^'\\])')$/.test(element) ||
        root.ino2ubiNumberLiterals.isNumericLiteral(element.replace(/^([+-])\s+/, '$1')))) return null;
    return BigInt(elements.length) > size ? { name: m[1], size: m[2].trim(), count: elements.length } : null;
  }

  function checkArrayAndDefineSafety(code, parsed, definitions = effectiveArrayDefines(String(code || ''), parsed)) {
    const errors = [], warnings = [];
    const addError = message => { if (!errors.includes(message)) errors.push(message); };
    const source = String(code || '');
    const parameterExtents = new Map();
    const current = typeof parseArduinoCode === 'function' && parsed ? parseArduinoCode(source) : undefined;
    if (parsed?.nativeArrayPlan && current?.nativeArrayPlan &&
        JSON.stringify(parsed.nativeArrayPlan)===JSON.stringify(current.nativeArrayPlan))
      for (const name of current.nativeArrayPlan.extents) {
        const size=root.ino2ubiReverseProject.nativeArrayExtent(parsed,name);
        if (size!==null) parameterExtents.set(name,size);
      }

    // Check declarations already extracted by the parser, not references such
    // as eventState[head]. This keeps diagnostics focused on C array extents.
    const declarations = [
      ...((parsed && parsed.static_declarations) || []),
      ...((parsed && parsed.extra_declarations) || [])
    ];
    for (const raw of declarations) {
      const decl = String(raw || '');
      if (cppInferredRawCharArray(decl) || cppStringPointerArray(decl)) continue;
      const match = arrayDeclarator(decl);
      if (!match) continue;
      for (const dim of match[2].matchAll(/\[([^\]]*)\]/g)) {
        const size = dim[1].trim();
        if (arrayExtent(size, definitions, parameterExtents) === null)
          addError('Массив ' + match[1] + '[' + size + ']: указывайте размер явным положительным числом или макросом с таким целочисленным литералом.');
      }
    }
    // A project saved by the old parser may contain a scalar variable for
    // an array declaration. Refuse to emit that stale data; a fresh parse
    // reconstructs the real declaration without losing its [size].
    if (typeof parseArduinoCode === 'function' && parsed) {
      const freshArrays = (current.static_declarations || []).filter(arrayDeclarator);
      for (const decl of freshArrays) {
        const overflow = literalArrayOverflow(decl, definitions, parameterExtents);
        if (overflow) addError('Массив ' + overflow.name + '[' + overflow.size + ']: слишком много элементов инициализации (' + overflow.count + ').');
      }
      const savedArrays = new Set((parsed.static_declarations || []).map(d => String(d).replace(/\s+/g, ' ').trim()));
      for (const decl of freshArrays) {
        if (!savedArrays.has(String(decl).replace(/\s+/g, ' ').trim())) {
          addError('Проект содержит массив из старого парсера (' + decl.trim() + '). Нажмите «Парсить код» повторно, затем проверьте настройки блока.');
        }
      }
    }
    const structural = maskNonCode(source);
    if (/\b(?:bufferSize|BufferSize)\b/.test(structural) && /\[[1-9][0-9]*\]/.test(structural))
      warnings.push('При использовании отдельного bufferSize ограничивайте его фактической ёмкостью массива, чтобы избежать выхода за границы.');
    return { errors, warnings };
  }

  // FLProg injects each block's setup/loop code into the shared Arduino
  // setup()/loop(). An early return here skips every block following it.
  // Returns inside helpers/lambdas remain valid C++ and do not exit the shared function.
  function checkSharedExecutionSafety(code) {
    const errors = [];
    for (const section of ['setup', 'loop']) {
      const body = extractFunctionBody(String(code || ''), section);
      if (!body) continue;
      const masked = maskNonCode(body); // preserve offsets; ignore comments & literals
      const returns=Array.from(masked.matchAll(/\breturn\b/g));
      if (!returns.length) continue;
      let earlyReturn;
      try {
        const locals=cppLocalBindings(body);
        earlyReturn=returns.some(found=>!locals.inLambda(found.index));
      } catch (error) {
        errors.push(error.message);
        continue;
      }
      if (earlyReturn) {
        errors.push('return внутри ' + section + '(): нельзя использовать в коде блока FLProg — он завершит общий ' + section + '() и пропустит следующие блоки. Замените ранний выход на if/else или вынесите логику во вспомогательную функцию.');
      }
    }
    return { errors, warnings: [] };
  }

  // A while-loop is legal C++ and does not inherently break the parser.
  // However, it may block the shared FLProg loop/setup. Report only actionable
  // warnings, and diagnose malformed loop conditions conservatively.
  function checkWhileSafety(code) {
    const errors = [], warnings = [];
    const source = String(code || '');
    // The existing parser masks comments, character literals, and strings while
    // preserving every character offset. Ignore preprocessor directive lines.
    const masked = maskNonCode(source).replace(/^[ \t]*#[^\n]*/gm,
      line => line.replace(/[^\n]/g, ' '));
    const loops = /\bwhile\s*\(/g;
    let match;
    while ((match = loops.exec(masked))) {
      const start = loops.lastIndex;
      let pos = start, depth = 1;
      for (; pos < masked.length && depth > 0; pos++) {
        if (masked[pos] === '(') depth++;
        else if (masked[pos] === ')') depth--;
      }
      const lineNo = source.slice(0, match.index).split('\n').length;
      if (depth !== 0) {
        errors.push('while() на строке ' + lineNo + ': не закрыта круглая скобка условия; проверьте синтаксис.');
        break;
      }
      const condition = masked.slice(start, pos - 1).trim();
      const compound = /&&|\|\||\?/.test(condition);
      const constantTrue = /^(?:true|1|\(\s*true\s*\)|\(\s*1\s*\))$/.test(condition);
      if (constantTrue)
        warnings.push('while() на строке ' + lineNo + ': постоянное истинное условие; цикл без выхода может остановить остальные блоки FLProg.');
      else if (compound)
        warnings.push('Сложный while() на строке ' + lineNo + ': несколько условий допустимы в C++, но проверьте перенос через ino2ubi и гарантированное завершение цикла.');
      else
        warnings.push('while() на строке ' + lineNo + ': убедитесь, что цикл быстро завершается и не задерживает остальные блоки FLProg.');
    }
    return { errors, warnings };
  }

  // A-04 / A-05: the parser reads directives only from the section before the
  // first setup()/loop(). A directive anywhere else outside a function body, and
  // any directive that the generator cannot reproduce, used to be dropped
  // silently. Block them with an explicit location instead.
  // Name of a global array from a parser declaration such as `const int values[10] = {0};`.
  const PRIMITIVE_ARRAY_ELEMENTS = /^(?:int|long|short|char|bool|boolean|byte|float|double|String|u?int(?:8|16|32)_t)$/;
  function arrayDeclarator(decl) {
    const source = String(decl), initializer = findParameterDefault(source);
    const head = maskNonCode(initializer < 0 ? source : source.slice(0, initializer));
    return /\b([A-Za-z_]\w*)\s*((?:\[[^\]]*\]\s*)+)\s*(?:PROGMEM\s*)?(?=;|\{|$)/.exec(head);
  }

  function validateConverterInput(code, parsed, enableInput, allowMultipleInstances = false,
                                  { checkFlow = true, allowExistingEnableContact = false, nativeContacts,
                                    board = 'esp32', runtimeSource = code, nativeOutputArchive = false, reconstructionArchive = false } = {}) {
    const definitions = effectiveArrayDefines(String(code || ''), parsed);
    const safety = checkArrayAndDefineSafety(code, parsed, definitions);
    const flow = checkFlow ? checkSharedExecutionSafety(root.ino2ubiSyntax?.maskInactive(code) ?? code) : { errors: [], warnings: [] };
    const loops = checkWhileSafety(code);
    const errors = [...safety.errors, ...flow.errors, ...loops.errors];
    const warnings = [...safety.warnings, ...flow.warnings, ...loops.warnings];
    for (const reason of root.ino2ubiReverseProject?.reconstructionIssues(code) || [])
      (reconstructionArchive ? warnings : errors).push('Реконструкция INO неполная: ' + reason + ' [INO-RECONSTRUCTION-INCOMPLETE]');
    // Always check the source rather than trusting saved .i2u.json metadata.
    const fresh = typeof parseArduinoCode === 'function' ? parseArduinoCode(code) : parsed;
    const nativePlan=fresh.nativeContainerPlan?.complete &&
      JSON.stringify(fresh.nativeContainerPlan)===JSON.stringify(parsed.nativeContainerPlan) ? fresh.nativeContainerPlan : null;
    const retainedContact=(name,info)=>{
      const original=nativePlan?.block.variables[name];
      return original && ['role','type','alias','condition','conditionType','nativeName'].every(key=>original[key]===info[key]);
    };
    function nativeTaggedDeclaration(declaration) {
      const name=/\b([A-Za-z_]\w*)\s*;?$/.exec(declaration)?.[1];
      return name && nativePlan?.block.codeParts.some(part=>part.scope==='instance' && part.section==='declare' &&
        part.source.split('\n').some(line=>line.trim()===declaration) &&
        part.nativeTokens.some((token,index)=>token.kind==='instance-uuid' &&
          new RegExp('\\b'+name+'_?$').test(part.nativeTokens[index-1]?.text || '') &&
          /^\s*;/.test(part.nativeTokens[index+1]?.text || '')));
    }
    if (!nativeOutputArchive && root.ino2ubiReverseProject && (parsed.nativeOutputBindings?.length ||
        code.includes('INO2UBI_NATIVE_OUTPUTS_V1') || code.includes('INO2UBI_FULL_OUTPUT') || code.includes('FLProg: выражение при чтении') || code.includes('// FLProg: выход ')))
      errors.push(...root.ino2ubiReverseProject.portableOutputErrors(parsed,fresh,code));
    const globals = String(fresh.global_declarations_raw || '');
    const cleanGlobals = typeof maskNonCode === 'function' ? maskNonCode(globals) : globals;
    const known = new Set(typeof PRIMITIVE_TYPES !== 'undefined' ? PRIMITIVE_TYPES : []);
    const typeAliases=new Map((fresh.extra_declarations||[]).map(line=>cppTypeAlias(String(line)))
      .filter(Boolean).map(({name,type})=>[name,type]));
    const managed=cppManagedDeclarations(fresh);
    if (allowMultipleInstances&&[...managed.records.values()].some(record=>record.bleBase))
      errors.push('BLE [BLE-SINGLE-INSTANCE]: стек BLE и callbacks требуют режима «один экземпляр».');
    function knownScalar(name) {
      for (let i=0;i<typeAliases.size && typeAliases.has(name);i++) name=typeAliases.get(name);
      return known.has(name)||!!cppResolveManagedType(managed.names,name);
    }
    const declarations = cleanGlobals.replace(/^[ \t]*#(?:include|define|pragma)[^\n]*/gm, '');
    let outsideRecords = cppSupportedStructSource(globals,managed);
    // Mask only complete proven declarations actually retained in the parsed
    // raw-array list. Other pointers keep the existing blocking diagnostic.
    const retainedStringArrays = new Set((fresh.static_declarations || [])
      .filter(cppStringPointerArray).map(d => maskComments(d).trim()));
    if (retainedStringArrays.size) {
      const rawGlobals = maskCppDirectives(maskComments(globals), cppDirectives(globals));
      for (const [statement,start] of splitStatements(rawGlobals)) {
        if (!retainedStringArrays.has(statement.trim()+';')) continue;
        const offset = rawGlobals.indexOf(statement,start);
        outsideRecords = outsideRecords.slice(0,offset) + outsideRecords.slice(offset,offset+statement.length).replace(/[^\r\n]/g,' ') + outsideRecords.slice(offset+statement.length);
      }
    }
    if (board === 'stm32f103' && !allowMultipleInstances && root.ino2ubiStm32Resources) {
      for (const declaration of fresh.extra_declarations || []) {
        if (!root.ino2ubiStm32Resources.peripheralPointer(declaration)) continue;
        const at = outsideRecords.indexOf(declaration);
        if (at >= 0) outsideRecords = outsideRecords.slice(0, at) +
          declaration.replace(/[^\r\n]/g, ' ') + outsideRecords.slice(at + declaration.length);
      }
    }
    // 64-bit and uncommon primitive types must never be silently mapped to 32-bit.
    if (/\b(?:long\s+long|(?:u?int64_t)|unsigned\s+(?:int|char|short)|signed\s+char|int8_t|size_t)\s+[A-Za-z_*&]/.test(outsideRecords))
      errors.push('Неподдерживаемый глобальный тип C++: безопасное отображение типа в FLProg не доказано; используйте поддерживаемый тип либо отдельную реализацию.');
    // Pointers, references, multidimensional indirection, pointer qualifiers.
    if (/(?:^|[;{}\n])\s*(?:(?:static|extern|const|volatile|unsigned|signed|struct)\s+)*(?:[A-Za-z_]\w*(?:::[A-Za-z_]\w*)*(?:\s*<[^;{}]+>)?(?:\s+[A-Za-z_]\w*)?)\s*[*&]+\s*(?:const\s+|volatile\s+|[*&]\s*)*[A-Za-z_]\w*/m.test(outsideRecords))
      errors.push('Глобальный указатель/ссылка C++: безопасная генерация и изоляция пока не поддерживаются. Это сознательное ограничение: указатель, общий для нескольких экземпляров блока, может привести к конфликту (например, глобальный hw_timer_t* timer). Защита сохранена; вынесите логику в вызовы API FLProg или в локальные переменные функций.');
    // Simple primitive static globals are isolated with FLProg UUID tags in Professional.
    // Reject any non-primitive/static object, function-local static with nontrivial
    // constructor, or unsupported declarator rather than silently sharing state.
    const promotedDeclarations=new Map();
    for (const [name,info] of Object.entries(parsed?.variables||{})) {
      const raw=info.candidateRawDeclaration;
      if (info.role!=='parameter' || !info.candidateSourceType ||
          !['extra_declarations','static_declarations'].includes(raw?.field) || parsed[raw.field]?.[raw.index]!=='') continue;
      const tokens=cppTokens(String(fresh[raw.field]?.[raw.index]||''));
      const initializer=tokens.findIndex(token=>token.text==='='||token.text==='{');
      if (tokens[initializer-1]?.text===name) {
        if (!promotedDeclarations.has(raw.field)) promotedDeclarations.set(raw.field,new Set());
        promotedDeclarations.get(raw.field).add(raw.index);
      }
    }
    if (allowMultipleInstances) for (const [index,raw] of (fresh.static_declarations || []).entries()) {
      if (promotedDeclarations.get('static_declarations')?.has(index)) continue;
      const decl=String(raw).trim();
      if (!/^static\s+/.test(decl)) continue;
      if (!isolatedStaticName(decl, definitions))
        errors.push('Глобальная static-конструкция не может быть безопасно изолирована по экземплярам: '+decl.slice(0,90));
    }
    if (/\bclass\b|\b(?:enum|struct|union)\s+[A-Za-z_]\w*\s*[{;:]/.test(outsideRecords))
      errors.push('Глобальные enum/struct/class/union требуют отдельного безопасного преобразования.');
    // Template objects reach the declare section untagged: harmless for one instance only.
    if (allowMultipleInstances && /\b(?:std::)?[A-Za-z_]\w*\s*<[^;\n]+>\s+[A-Za-z_]\w*\s*[;=({]/.test(declarations))
      errors.push('Шаблонный глобальный объект: независимость экземпляров не подтверждена. Для режима «один экземпляр» снимите галочку «Использовать блок несколько раз в одном проекте».');
    // Validated arrays of managed structs have already been masked. Keep the
    // existing primitive whitelist for all remaining global arrays.
    if (allowMultipleInstances) {
      const arrayDecl = /(?:^|[;\n])\s*(?:const\s+|volatile\s+)*([A-Za-z_]\w*(?:::[A-Za-z_]\w*)*)\s+[A-Za-z_]\w*\s*\[[^\]]*\]/gm;
      let am;
      while ((am = arrayDecl.exec(outsideRecords))) {
        if (!PRIMITIVE_ARRAY_ELEMENTS.test(am[1]) && !known.has(am[1])) {
          errors.push('Глобальный массив: для элементов типа «' + am[1] + '» не подтверждена безопасная изоляция экземпляров.');
          break;
        }
      }
    }
    // A-03: an array declared inside a declarator list (int a = 1, c[3];) is not
    // at the start of a statement, so the check above cannot see it. The parser
    // moves such arrays into static_declarations; block every non-static one here.
    // Arrays found by the parser are all primitive-typed (see parser.js). Check their names:
    // the per-instance suffix is added to the name, so it must be unique and not shared with
    // another global entity of the same block.
    const arrayNames = [];
    for (const raw of (fresh.static_declarations || [])) {
      const d = String(raw).trim();
      if (/^static\b/.test(d) && !cppStringPointerArray(d)) continue;
      const nm = arrayDeclarator(d)?.[1];
      if (nm) arrayNames.push(nm);
    }
    {
      const seen = new Set();
      const others = new Set([
        ...Object.keys(fresh.variables || {}),
        ...(fresh.defines || []).map(x => x.name),
        ...Object.entries(fresh.functions || {}).filter(([k]) => k !== 'setup' && k !== 'loop').map(([k, f]) => f.name || k)
      ]);
      for (const nm of arrayNames) {
        if (seen.has(nm)) errors.push('Конфликт имени массива ' + nm + ': массив объявлен повторно.');
        else if (others.has(nm)) errors.push('Конфликт имени массива ' + nm + ': то же имя используется у переменной, #define или функции блока.');
        seen.add(nm);
      }
    }
    // Nested constructor expressions can be mistaken for a primitive declaration
    // by the lightweight parser (for example: String obj(String(pin));).
    // Refuse the unsafe case instead of silently exporting a wrong variable.
    if (/\bString\s+[A-Za-z_]\w*\s*\(\s*String\s*\(/.test(declarations))
      errors.push('Вложенный конструктор String не поддерживается надёжно: экспорт остановлен, чтобы не потерять объявление объекта.');
    for (const [index,declaration] of (fresh.extra_declarations || []).entries()) {
      if (promotedDeclarations.get('extra_declarations')?.has(index)) continue;
      const d=String(declaration).trim();
      // A-02: also catches lists such as `Servo s1, s2;`.
      if (allowMultipleInstances && /^[A-Za-z_]\w*(?:::[A-Za-z_]\w*)*\s+[A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*\s*;?$/.test(d) && !knownScalar(d.split(/\s+/)[0]) && !nativeTaggedDeclaration(d))
        errors.push('Объект без аргументов конструктора ('+d+'): невозможно гарантировать UUID каждого экземпляра. Задайте аргументы конструктора либо снимите галочку «Использовать блок несколько раз в одном проекте».');
      // constexpr/inline/thread_local variables are copied verbatim (no UUID): two instances would redefine them.
      if (allowMultipleInstances && /^(?:constexpr|inline|thread_local)\b/.test(d))
        errors.push('Глобальное объявление «'+d.replace(/\s+/g,' ').slice(0,60)+'» не получит UUID экземпляра: при нескольких экземплярах будет переопределено. Используйте обычную глобальную переменную (const/volatile допустимы) либо снимите галочку «Использовать блок несколько раз в одном проекте».');
    }
    const structural = typeof maskNonCode === 'function' ? maskNonCode(String(code)) : String(code);
    // Early detection of unsupported arbitrary globals without preventing include directives.
    // CPP-MULTILINE is reported with its line by conversion-safety.js; keep a fallback if it is absent.
    if (!root.ino2ubiConversionSafety && /^\s*#define[^\n]*\\\s*$/m.test(structural))
      errors.push('Многострочный #define с продолжением строки пока не поддерживается безопасно.');
    if (/\b(?:WiFi|Wire|Serial|Serial1|Serial2)\s*\.\s*begin\s*\(/.test(structural))
      warnings.push('Общий аппаратный ресурс: убедитесь, что Wi-Fi, I2C или UART инициализируется единственным владельцем.');
    // Every instance runs its own setup(): an exclusive resource would be initialised once per instance.
    if (allowMultipleInstances && root.ino2ubiConversionSafety && root.ino2ubiConversionSafety.exclusiveResources) {
      for (const hit of root.ino2ubiConversionSafety.exclusiveResources(runtimeSource))
        warnings.push('Риск выполнения [MULTI-RESOURCE] (строка ' + hit.line + '): блок использует ' + hit.what + '; при нескольких экземплярах инициализация/регистрация повторится в каждом экземпляре. ' +
          hit.advice + ' Либо снимите галочку «Использовать блок несколько раз в одном проекте».');
    }
    // An unrecognized annotated input/output/parameter must never disappear.
    maskComments(globals, pos=>{
      const end = globals.indexOf('\n', pos);
      const comment = globals.slice(pos, end < 0 ? globals.length : end);
      if (!/^\/\/\s*(?:in|out|par|input|output|parameter)(?=\s*(?::|$))/i.test(comment)) return;
      const decl = cleanGlobals.slice(globals.lastIndexOf('\n', pos-1)+1, pos).trim();
      const m = decl.match(/\b([A-Za-z_]\w*)\s*(?:=[^;]*|\{[^;]*\})?;\s*$/);
      if (m && !Object.prototype.hasOwnProperty.call(fresh.variables||{},m[1]))
        errors.push('Помеченное объявление '+m[1]+' не распознано как контакт/параметр FLProg: экспорт заблокирован.');
    });
    // The generator groups variables, constructors and helpers; reject known
    // dependency-on-source-order patterns rather than moving declarations blindly.
    const knownGlobals = Object.keys(fresh.variables || {});
    for (const raw of fresh.extra_declarations || []) {
      const declaration = String(raw);
      const initializer = maskNonCode(declaration).replace(/^[^=(]*[=(]/,'');
      const firstName = knownGlobals.find(n => new RegExp('\\b'+n+'\\b').test(initializer));
      if (firstName && !/^PubSubClient\s/.test(declaration) &&
          !(Array.isArray(parsed.declaration_order) && parsed.declaration_order.length))
        errors.push('Глобальный конструктор зависит от переменной '+firstName+'; отсутствуют данные исходного порядка объявлений. Перепарсите скетч.');
    }
    // Input/output variables cannot be declared const/volatile and rewritten as FLProg contacts safely.
    for (const [name, info] of Object.entries((parsed && parsed.variables) || {})) {
      if (info && info.role !== 'variable' && /\b(?:const|volatile|static)\b/.test(info.qualifiers || '') &&
          !(info.role==='parameter' && info.qualifiers.trim()==='const' && fresh.nativeArrayPlan &&
            root.ino2ubiReverseProject.nativeConstantParameter(fresh,name) && root.ino2ubiReverseProject.nativeConstantParameter(parsed,name)))
        errors.push('Контакт/параметр '+name+': квалификаторы const/volatile/static не поддержаны для роли '+info.role+'.');
    }
    // Only non-primitive element types are object arrays. Primitive arrays
    // already receive the blocking error above, so do not mislabel them.
    const objectArray = /^\s*(?:const\s+|volatile\s+)*([A-Za-z_]\w*(?:::[A-Za-z_]\w*)*)\s+[A-Za-z_]\w*\s*\[[^\]\n]*\]/gm;
    let arrayMatch;
    while ((arrayMatch=objectArray.exec(outsideRecords))) {
      if (allowMultipleInstances && !known.has(arrayMatch[1]) && !/^(?:int|long|short|char|bool|byte|float|double|unsigned|signed|size_t|u?int(?:8|16|32|64)_t)$/.test(arrayMatch[1])) {
        warnings.push('Массивы объектов C++ требуют ручной проверки нескольких экземпляров: имена не всегда получают UUID.');
        break;
      }
    }
    if (!code.trim()) errors.push('Исходный код пуст.');
    if (!fresh.entry_points?.includes('setup'))
      errors.push('Не найдена функция void setup() {...}.');
    if (!fresh.entry_points?.includes('loop'))
      errors.push('Не найдена функция void loop() {...}.');
    const vars = parsed.variables || {};
    const pins = Object.entries(vars).filter(([, value]) => ['input','output','parameter'].includes(value.role));
    for (const [name, val] of pins) {
      const reuseEnableContact = allowExistingEnableContact && name === 'En' && ['bool', 'boolean'].includes(val.type);
      if (val.role === 'input' && enableInput && (val.alias || name) === 'En' && !reuseEnableContact)
        errors.push('Вход En уже есть в исходном коде, отключите автоматическое добавление En.');
      const original = nativeContacts && Object.hasOwn(nativeContacts, name) ? nativeContacts[name] :
        fresh.nativeOutputContactNames?.includes(name) && !fresh.nativeOutputBindingErrors?.length ? fresh.variables[name] : undefined;
      const retainedNativeLabel = retainedContact(name,val) || original?.role === val.role && original.alias === val.alias;
      const fullCopyLabel = /^\s*\/\/ INO2UBI_FULL_COPY\s*$/m.test(code) && fresh.variables[name]?.alias === val.alias;
      if (val.role !== 'parameter' && val.alias !== name && val.alias !== '' && !retainedNativeLabel && !fullCopyLabel &&
          !/^[A-Za-z_][A-Za-z_0-9]*$/.test(val.alias || ''))
        errors.push('Псевдоним для ' + name + ' должен быть допустимым C++ идентификатором.');
    }
    if (enableInput) {
      const taken = [];
      if (vars.En && vars.En.role !== 'input') taken.push('переменная/параметр En');
      if ((parsed.defines || []).some(d => d.name === 'En')) taken.push('#define En');
      if (Object.entries(parsed.functions || {}).some(([key, f]) => (f.name || key) === 'En')) taken.push('функция En');
      if ((fresh.extra_declarations || []).some(d => /(?:^|[\s*&,])En\s*(?:[;=({,\[]|$)/.test(maskNonCode(String(d))))) taken.push('глобальный объект En');
      if ((fresh.static_declarations || []).some(d => /\bEn\s*(?:[;=\[,])/.test(maskNonCode(String(d))))) taken.push('глобальный массив/static En');
      if (pins.some(([n, v]) => v.role !== 'parameter' && n !== 'En' && (v.alias || n) === 'En')) taken.push('контакт с псевдонимом En');
      if (taken.length)
        errors.push('Имя En занято (' + taken.join(', ') + '): автоматический вход En создать нельзя. Переименуйте идентификатор в коде или отключите галочку En.');
    }
    // Parameter defaults are validated by the generator at export time; report the same problems now,
    // while the user can still fix the sketch, instead of failing only when «Создать .ubi» is pressed.
    if (root.ino2ubiProfessional && root.ino2ubiProfessional.validateParameterDefault) {
      const checkDefault = (name, info) => {
        try { root.ino2ubiProfessional.validateParameterDefault(name, info); }
        catch (error) { errors.push(String(error.message)); }
      };
      for (const [name, info] of Object.entries(fresh.variables || {})) if (info.role === 'parameter') checkDefault(name, info);
      for (const d of fresh.defines || []) if (d.role === 'parameter') checkDefault(d.name, { type: d.type || 'String', default: d.value });
    }
    const contactsByAlias = new Map();
    for (const [name,info] of pins.filter(([,v])=>v.role!=='parameter')) {
      const alias=info.alias || name;
      if (!contactsByAlias.has(alias)) contactsByAlias.set(alias,[]);
      contactsByAlias.get(alias).push([name,info]);
    }
    if ([...contactsByAlias.values()].some(group=>group.length>1 && !group.every(([name,info])=>
      retainedContact(name,info) || fresh.nativeOutputContactNames?.includes(name) && !fresh.nativeOutputBindingErrors?.length &&
      fresh.variables[name]?.alias===info.alias && fresh.variables[name]?.role===info.role)))
      errors.push('Повторяются названия входов или выходов.');
    for (const [key, fn] of Object.entries(parsed.functions || {})) {
      const fnName = fn.name || key;
      if (splitFunctionParameters(fn.params || '').some(p=>findParameterDefault(p)>=0))
        warnings.push('Функция ' + fnName + ' имеет параметры по умолчанию: FLProg может не сохранить значения по умолчанию; передавайте их явно при вызове.');
      if (/[.]{3}|\(\s*\*/.test(maskNonCode(fn.params || '')))
        warnings.push('Функция ' + fnName + ' использует параметры, требующие ручной проверки после конвертации.');
    }
    if (/\bdelay\s*\(/.test(structural)) warnings.push('delay() блокирует выполнение других блоков FLProg.');
    if (/\bfor\s*\(\s*;\s*;\s*\)/.test(structural))
      warnings.push('Бесконечный цикл может остановить выполнение схемы FLProg.');
    // Conditionals outside functions are already blocked above; inside function
    // bodies they are kept verbatim and only need a review.
    if (cppDirectives(code).some(d=>d.depth && /^(?:if|ifdef|ifndef)$/.test(d.kind)))
      warnings.push('Условная компиляция #if/#ifdef внутри функций сохраняется; проверьте результат после импорта.');
    if (/^\s*#define\s+\w+\(/m.test(structural))
      warnings.push('Функциональный макрос #define: проверьте сохранение определения и вызовов в итоговом C++ FLProg.');
    // conversion-safety.js / runtime-safety.js produce ID-tagged findings with line numbers.
    // Professional keeps complete signatures and the parser's declaration order.
    if (root.ino2ubiConversionSafety) {
      const skip = new Set(['CPP-DEFAULT', 'CPP-FUNCTION', 'CPP-ARGUMENT', 'GLOBAL-ORDER']);
      for (const issue of root.ino2ubiConversionSafety.inspect(code, fresh, {professional:true}))
        if (!skip.has(issue.id) && !errors.includes(issue.message)) errors.push(issue.message);
    }
    if (root.ino2ubiRuntimeSafety) {
      for (const message of root.ino2ubiRuntimeSafety.inspect(runtimeSource, fresh, { board }).warnings)
        if (!warnings.includes(message)) warnings.push(message);
    }
    return { errors, warnings };
  }

  // Preserve comments and strings when substituting identifiers for edited pin aliases.
  function replaceCodeIdentifiers(code, map) {
    let result = '', cursor = 0;
    for (const {text,pos} of cppTokens(code)) {
      if (!/^[A-Za-z_]\w*$/.test(text) || !Object.prototype.hasOwnProperty.call(map,text)) continue;
      result += code.slice(cursor,pos) + map[text];
      cursor = pos + text.length;
    }
    return result + code.slice(cursor);
  }

  root.ino2ubiCompat = { readText, openSourceFile, makeProject, restoreSettings, targetDescription, validateProjectState, profileForCore, profileForId, profileForWorkspace, targetGroupSettings, sourcePlatformSettings,
    inspectGeneratedXml, validateConverterInput, checkArrayAndDefineSafety, checkSharedExecutionSafety, checkWhileSafety, replaceCodeIdentifiers, isolatedStaticName };
})(typeof window !== 'undefined' ? window : globalThis);
