/* Platform preflight for the FLProg reference and experimental profiles. */
(function (root) {
  'use strict';

  const supported = profile => ARDUINO_PROFILES.some(target => target.id === profile?.id &&
    target.board === profile.board && target.core === profile.core &&
    (target.board !== 'STM32F103' || STM32F103_GROUPS.includes(profile.controllerGroup)));
  const gap = text => text.replace(/[^\r\n]/g, ' ');
  const conditional = /^(?:if|ifdef|ifndef|elif|elifdef|elifndef|else|endif)$/;
  const includeLiteral = directive => /^#\s*include\s*(?:<([^>\r\n]+)>|"([^"\r\n]+)")\s*$/.exec(directive.raw);
  const headerOf = directive => {
    const literal = includeLiteral(directive);
    return literal?.[1] ?? literal?.[2];
  };
  const macroNames = ['RT_HW_CORE_ESP32', 'RT_HW_CORE_ESP8266', 'RT_HW_CORE_STM32', 'RT_HW_ESP32_CORE_V2', 'RT_HW_ESP32_CORE_V3'];
  const libraryAudit = root.ino2ubiLibraryAudit;
  const diagnostic = root.ino2ubiDiagnostics;
  const transportProfiles = new Map([
    ['AsyncTCP.h', { board: 'ESP32', library: 'AsyncTCP' }],
    ['ESPAsyncTCP.h', { board: 'ESP8266', library: 'ESPAsyncTCP' }]
  ]);
  const transportClients = new Map([
    ['AsyncMqttClient.h', 'async-mqtt-client'],
    ['AsyncMqttClient.hpp', 'async-mqtt-client'],
    ['ESPAsyncWebServer.h', 'ESPAsyncWebServer']
  ]);
  const transportGuard = 'ASYNCTCP_H_';
  const excludesArchitecture = (architectures, board) => architectures?.length &&
    !architectures.includes('*') && !architectures.includes(board);

  function inspect(source, profile, bundled = new Map(), inherited) {
    const is8266 = profile.board === 'ESP8266';
    const isSTM32 = profile.board === 'STM32F103';
    const activeMacros = new Set(isSTM32 ? ['RT_HW_CORE_STM32'] : is8266 ? ['RT_HW_CORE_ESP8266'] : [
      'RT_HW_CORE_ESP32', 'RT_HW_ESP32_CORE_V' + profile.core.split('.')[0]
    ]);
    const libraryMacros = new Map(macroNames.map(name => [name, {
      defined: activeMacros.has(name),
      value: activeMacros.has(name) ? undefined : 0
    }]));
    for (const name of ['RT_HW_CORE_CODE', 'RT_HW_ARCH_CODE'])
      libraryMacros.set(name, { defined: true, value: isSTM32 ? 600 : is8266 ? 400 : 500 });
    if (isSTM32) {
      const model = ['STM32F103xB', 'STM32F103xE'].includes(profile.controllerGroup);
      libraryMacros.set('RT_HW_CORE_MCU_STM32F103', { defined: model, value: model ? undefined : 0 });
      const [major, minor, patch] = profile.core.split('.').map(Number);
      for (const [name, value] of [['MAJOR', major], ['MINOR', minor], ['PATCH', patch]])
        libraryMacros.set('RT_HW_CORE_VERSION_' + name, { defined: true, value });
    }
    function reachesRT(header, provider, path, visited = new Set(), context) {
      if (!header || bundled.has('RT_HW_BASE.h')) return false;
      let attached = libraryAudit.resolveSTM32(header, bundled);
      const relative = provider && libraryAudit.relativeHeader(path, header);
      if (relative && libraryAudit.embeddedFiles(provider).has(relative))
        attached = { kind: 'embedded', providers: [provider] };
      if (attached.kind !== 'embedded') return libraryAudit.dependencies([header], profile, bundled).has('RT_HW_BASE.h');
      const owner = attached.providers[0];
      const localPath = relative && owner === provider && libraryAudit.embeddedFiles(owner).has(relative) ? relative : header;
      const key = owner.name + '/' + localPath;
      if (visited.has(key)) return false;
      visited.add(key);
      const file = libraryAudit.embeddedFiles(owner).get(localPath);
      if (!file) return false;
      const code = new TextDecoder().decode(file.bytes);
      const guard = headerGuard(code);
      let reaches = false;
      const result = root.ino2ubiPlatformDetection.branchRanges((guard && context?.definitions.get(guard)?.defined !== true ? '#undef ' + guard + '\n' : '') + code, profile, {
        inherited: context,
        includeMacros: (directive, definitions, locals) => {
          if (reachesRT(headerOf(directive), includeLiteral(directive)?.[2] ? owner : undefined, localPath, visited, { definitions, locals })) { reaches = true; return libraryMacros; }
          return [];
        }
      });
      visited.delete(key);
      return result.valid && reaches;
    }
    const { valid, ranges, includeStates } = root.ino2ubiPlatformDetection.branchRanges(source, profile, {
      inherited, captureIncludes: isSTM32,
      includeMacros: (directive, definitions, locals) => (isSTM32 ? reachesRT(headerOf(directive), undefined, undefined, new Set(), { definitions, locals }) :
        libraryAudit.dependencies([headerOf(directive)], profile, bundled).has('RT_HW_BASE.h')) ? libraryMacros : []
    });
    const masked = predicate => valid ? ranges.map(({ start, end, active }) => {
      const text = source.slice(start, end);
      return predicate(active) ? text : gap(text);
    }).join('') : gap(source);
    const definite = masked(active => active === true);
    const possible = masked(active => active !== false);
    const directives = cppDirectives(possible);
    const definiteDirectives = cppDirectives(definite);
    const activePositions = new Set(definiteDirectives.map(directive => directive.position));
    const dependencies = libraryAudit.dependencies(cppIncludeHeaders(possible), profile, bundled);
    const confirmedDependencies = libraryAudit.dependencies(cppIncludeHeaders(definite), profile, bundled);
    const issues = [];
    const add = (code, offset, severity, message, advice) => issues.push({
      code, offset, severity, message, advice, platformStatus: severity === 'error' ? 'incompatible' : 'review'
    });
    if (!valid) add('PLATFORM-CONDITION', cppDirectives(source).find(d => conditional.test(d.kind))?.position ?? 0,
      'warning', 'Не удалось установить активные ветви из-за несогласованных директив.', 'Сверьте пары #if и #endif, расположение #elif и #else.');
    for (const directive of directives) {
      if (directive.kind === 'error') {
        const active = activePositions.has(directive.position);
        add('PLATFORM-CONDITION', directive.position, active ? 'error' : 'warning',
          active ? 'Директива #error активна для выбранного профиля.' : 'Директива #error может быть активна при внешних настройках сборки.',
          'Проверьте сообщение директивы, выбранную платформу и значения макросов в FLProg.');
      } else if (directive.kind === 'include' && !headerOf(directive) && !is8266) {
        add('PLATFORM-LIBRARY', directive.position, 'info', 'Заголовок задаётся выражением препроцессора.',
          'Проверьте фактический заголовок после подстановки макроса.');
      }
    }
    return { definite, possible, dependencies, confirmedDependencies, issues, directives, activePositions, includeStates };
  }

  function includeContexts(source, activePositions) {
    const branch = [], contexts = new Map();
    for (const directive of cppDirectives(source)) {
      const { kind, position } = directive;
      if (/^(?:if|ifdef|ifndef)$/.test(kind)) branch.push(position);
      else if (/^(?:else|elif|elifdef|elifndef)$/.test(kind)) branch[branch.length - 1] = position;
      else if (kind === 'endif') branch.pop();
      else if (kind === 'include') contexts.set(position, { active: activePositions.has(position), branch: branch.join('/') });
    }
    return contexts;
  }

  function headerGuard(source) {
    const [opening, definition] = cppDirectives(source);
    const guard = /^#\s*ifndef\s+(\w+)\s*$/.exec(opening?.raw || '')?.[1] ||
      /^#\s*if\s*!\s*defined\s*\(\s*(\w+)\s*\)\s*$/.exec(opening?.raw || '')?.[1];
    return guard && cppMacroDefinition(definition?.raw || '')?.name === guard ? guard : undefined;
  }

  function transportDiagnostics(includes, activePositions, headers, bundled, profile, add, recordMismatch) {
    const expected = profile.board === 'ESP8266' ? 'ESPAsyncTCP.h' : 'AsyncTCP.h';
    const headerText = (provider, name) => {
      const file = provider.sourceEntries.find(entry => entry.name + (entry.extension || '') === name);
      return file?.bytes ? new TextDecoder().decode(file.bytes) : '';
    };
    const archiveProvider = header => {
      const providers = bundled.get(header);
      return providers?.size === 1 ? [...providers][0] : undefined;
    };
    const referenceProvider = (header, library) => {
      const item = headers.includes.find(entry => entry.name === header) ||
        libraryAudit.analyze(['#include <' + header + '>'], { targetProfile: profile.id }).includes[0];
      return item?.status === 'archive-match' && item.library === library;
    };
    const activeHeaders = source => {
      if (!source) return [];
      const guard = headerGuard(source);
      // Evaluate a first inclusion of this particular library header.
      return cppIncludeHeaders(inspect((guard ? '#undef ' + guard + '\n' : '') + source, profile).definite);
    };
    const transports = new Map(), clients = new Map();
    function remember(map, name, use) {
      const previous = map.get(name);
      if (!previous || (use.active && !previous.active) || (use.active === previous.active && use.position < previous.position))
        map.set(name, use);
    }
    function transportFact(header) {
      const reference = transportProfiles.get(header);
      const provider = archiveProvider(header);
      if (provider) {
        const text = headerText(provider, header);
        const names = activeHeaders(text);
        const matches = reference.board === 'ESP32' ? names.includes('sdkconfig.h') && names.includes('freertos/semphr.h') :
          names.includes('async_config.h') && activeHeaders(headerText(provider, 'ESPAsyncTCP.cpp')).includes('tcp_axtls.h');
        return { board: matches ? reference.board : undefined, guard: headerGuard(text), provider };
      }
      return !bundled.has(header) && referenceProvider(header, reference.library) ?
        { board: reference.board, guard: transportGuard, reference: true } : {};
    }
    for (const directive of includes) {
      const literal = includeLiteral(directive), header = literal?.[1] ?? literal?.[2];
      const position = directive.position, active = literal?.[1] !== undefined && activePositions.has(position);
      const provider = archiveProvider(header);
      if (transportProfiles.has(header)) {
        if (literal[1] !== undefined || provider) remember(transports, header, { directive, position, active, ...transportFact(header) });
        continue;
      }
      const client = transportClients.get(header);
      if (!client || (literal[1] === undefined && !provider) || excludesArchitecture(provider?.architectures, profile.board)) continue;
      let choices = [];
      if (provider) {
        choices = activeHeaders(headerText(provider, header));
        if (header === 'AsyncMqttClient.h' && choices.includes('AsyncMqttClient.hpp'))
          choices = activeHeaders(headerText(provider, 'AsyncMqttClient.hpp'));
      } else if (!bundled.has(header) && referenceProvider(header, client)) {
        choices = [expected];
      }
      const routed = [...new Set(choices.filter(name => transportProfiles.has(name)))];
      if (routed.length === 1) {
        const transport = routed[0];
        remember(clients, client, { position, active, transport });
        remember(transports, transport, { directive, position, active, ...transportFact(transport) });
      }
    }

    const mismatched = new Set();
    for (const [header, use] of transports) {
      if (!excludesArchitecture(use.provider?.architectures, profile.board)) continue;
      mismatched.add(header);
      recordMismatch(use.provider, use.directive, header, use.active);
    }
    const activeTransports = [...transports].filter(([header, use]) => use.active && !mismatched.has(header))
      .map(([header]) => header);
    const pair = [...transportProfiles.keys()].map(header => transports.get(header));
    if (pair.every(use => use?.active && use.guard === transportGuard)) {
      add('TRANSPORT', Math.max(...pair.map(use => use.position)), 'warning',
        (pair.some(use => use.reference) ? 'В комплектных заголовках FLProg 9.8.7 ' : 'Во вложенных заголовках ') +
        'AsyncTCP.h и ESPAsyncTCP.h используют общий защитный макрос ASYNCTCP_H_. При подключении обоих второй может быть пропущен.',
        'Оставьте для ' + profile.board + ' только <' + expected + '> и проверьте, какой транспорт подключают MQTT и веб-сервер.',
        { platformStatus: 'adapt' });
      return { activeTransports, clientTransports: new Map() };
    }

    for (const [header, use] of transports) {
      if (header === expected || mismatched.has(header)) continue;
      if (use.board) {
        const declaresTarget = use.provider?.architectures.includes(profile.board);
        const evidence = use.reference ? 'В FLProg 9.8.7 комплектный ' + header + ' предназначен для ' + use.board + '.' :
          'Во вложенном ' + header + ' обнаружены зависимости, характерные для ' + use.board + '.';
        add('TRANSPORT', use.position, use.active && !declaresTarget ? 'warning' : 'info',
          evidence + ' Для ' + profile.board + ' комплектные клиенты подключают ' + expected + '.',
          'Сверьте фактически выбранную библиотеку и активную ветку.',
          { platformStatus: use.active && !declaresTarget ? 'adapt' : 'review' });
      } else if (use.provider) {
        add('LIBRARY', use.position, 'info', 'Заголовок ' + header + ' есть во вложенной библиотеке. Его совместимость с ' +
          profile.board + ' требует проверки.', 'Сверьте исходники этой версии и выбранный профиль.',
          { platformStatus: 'review' });
      }
    }
    const matched = [...clients].filter(([, use]) => use.transport === expected && use.active && !mismatched.has(use.transport));
    if (matched.length && !profile.experimental) {
      const names = matched.map(([client]) => client === 'async-mqtt-client' ? 'AsyncMqttClient' : client);
      add('TRANSPORT', Math.min(...matched.map(([, use]) => use.position)), 'info',
        profile.experimental ? 'Для ' + profile.board + ' комплектный транспорт ' + names.join(' и ') + ' — ' + expected +
          '. Совместимость с Core ' + profile.core + ' не подтверждена.' :
          'Для ' + profile.board + ' проверенный транспорт ' + names.join(' и ') + ' — ' + expected + '.',
        'Оставьте выбор транспорта библиотеке и сверьте фактически подключённый вариант.',
        profile.experimental ? { platformStatus: 'review' } : { libraryNotice: 'compatible' });
    }
    return { activeTransports, clientTransports: new Map(matched.map(([client, use]) => [client, use.transport])) };
  }

  // Local FLProg 9.8.7 reference versions inspected in stage 31.5.1.
  // An archive provider takes precedence; an index match does not establish which
  // library Arduino will actually choose or whether the dependency will compile.
  function reviewAsync3311(includes, activePositions, headers, bundled, clientTransports, add, profile) {
    const references = new Map([
      ['AsyncTCP.h', ['AsyncTCP', '1.1.1', 'lwIP, FreeRTOS, ESP-IDF WDT']],
      ['AsyncMqttClient.h', ['async-mqtt-client', '0.8.2', 'AsyncTCP на ESP32']],
      ['AsyncMqttClient.hpp', ['async-mqtt-client', '0.8.2', 'AsyncTCP на ESP32']],
      ['ESPAsyncWebServer.h', ['ESPAsyncWebServer', '1.2.3', 'AsyncTCP, Mbed TLS']],
      ['ESPAsyncTCP.h', ['ESPAsyncTCP', '1.2.0', 'транспорт ESP8266']]
    ]);
    const checked = new Set();
    const ordered = [...includes].sort((a, b) => Number(activePositions.has(b.position)) - Number(activePositions.has(a.position)));
    for (const directive of ordered) {
      const header = headerOf(directive), reference = references.get(header);
      if (!reference) continue;
      const [name, version, dependencies] = reference;
      if (checked.has(name)) continue;
      checked.add(name);
      const providers = bundled.get(header);
      const provider = providers?.size === 1 ? [...providers][0] : undefined;
      const definite = activePositions.has(directive.position);
      const catalogMatch = headers.includes.some(item => item.name === header && item.library === name);
      const details = provider ? 'Вложенная библиотека «' + provider.name + '», версия ' + (provider.version || 'не указана') +
        ', architectures=' + (provider.architectures.join(',') || 'не указано') +
        (provider.depends ? ', depends=' + provider.depends : '') + '.' :
        providers?.size > 1 ? 'В архиве несколько поставщиков; фактическая версия не определена.' :
        catalogMatch ? 'В локальном FLProg проверен справочный пакет ' + name + ' ' + version + '; используемый провайдер не подтверждён.' :
          'Провайдер и версия не определены.';
      const client = transportClients.get(header);
      const transport = client && clientTransports.get(client);
      const transportProvider = transport && bundled.get(transport);
      const transportVersion = transportProvider?.size === 1 ? [...transportProvider][0].version : '';
      const dependency = transport ? ' Найден маршрут через ' + transport +
        (transportVersion ? ' (версия ' + transportVersion + ')' : ' (справочная версия ' +
          (references.get(transport)?.[1] || 'не установлена') + ', выбранная версия требует проверки)') + '.' : '';
      let evidence = !provider && !providers && catalogMatch && name === 'ESPAsyncWebServer' ?
        ' В справочной версии 1.2.3 обнаружены mbedtls_md5_*_ret и mbedtls_sha1_*_ret, имена которых изменены в IDF 5.x. Фактическую версию библиотеки и наличие слоя совместимости требуется проверить.' : '';
      if (provider && name === 'ESPAsyncWebServer') {
        const hits = [];
        const decoder = new TextDecoder();
        function visit(entries) {
          for (const entry of entries || []) {
            if (entry.entries) visit(entry.entries);
            else if (entry.bytes && /\.(?:h|hpp|cpp|c)$/.test(entry.extension || '')) {
              const file = entry.name + entry.extension;
              const source = inspect(decoder.decode(entry.bytes), profile).definite;
              const call = /\bmbedtls_(?:md5|sha1)_(?:starts|update|finish)_ret\s*\(/.exec(maskNonCode(source));
              if (call) hits.push(file + ' · ' + call[0].replace(/\s*\($/, '') +
                ' (строка ' + (source.slice(0, call.index).split('\n').length) + ')');
            }
          }
        }
        visit(provider.sourceEntries);
        if (hits.length) evidence = ' В активном исходнике найдены старые вызовы Mbed TLS: ' + hits.join('; ') +
          '. В IDF 5.x имена изменены; проверьте наличие совместимого слоя и сборку выбранной версии.';
      }
      add('LIBRARY-3311', directive.position, 'warning',
        (definite ? '' : 'Возможно активная ветвь. ') + '<' + header + '> — ESP32 Core 3.3.11. Совместимость не подтверждена. ' +
        details + ' Требуемая цепочка: ' + dependencies + '.' + dependency + evidence,
        'Проверьте фактические версии, architectures, зависимости и сборку всех исходников библиотеки для IDF 5.5.5.',
        { platformStatus: 'review' });
    }
  }

  // Resolve references through the existing library catalog. Only selected
  // embedded source files are inspected; native core internals are trusted headers.
  function stm32LibraryDiagnostics(source, profile, view, bundled) {
    const messages = new Map(), selectedHeaders = new Set(view.confirmedDependencies);
    const visited = new Map(), embeddedUnits = [], blockedProviders = new Set();
    const possibleHeaders = new Set(view.dependencies);
    const precedence = { info: 0, warning: 1, error: 2 };
    function emit(code, key, trace, severity, message, advice) {
      const actual = (!trace.active || trace.uncertainProvider) && severity === 'error' ? 'warning' : severity;
      const path = trace.chain.length > 1 ? ' Зависимость: ' + trace.chain.join(' → ') + '.' : '';
      const issue = { code: 'PLATFORM-' + code, offset: trace.offset, severity: actual,
        message: (!trace.active ? 'Возможно активная ветвь. ' : '') + message + path +
          (trace.uncertainProvider ? ' Возможно, локальный заголовок выбирает другого поставщика.' : ''),
        advice, platformStatus: actual === 'error' ? 'incompatible' : 'review' };
      const simpleMissing = code === 'LIBRARY-MISSING' && /^(?:depends\/)?[^/]+$/.test(key);
      const id = code + '/' + (simpleMissing ? key.replace(/^depends\//, '').replace(/\.(?:h|hpp)$/i, '').toLowerCase() : key);
      const prior = messages.get(id);
      if (!prior || precedence[actual] > precedence[prior.issue.severity] || trace.active && !prior.active ||
          simpleMissing && prior.key.startsWith('depends/') && !key.startsWith('depends/') && precedence[actual] >= precedence[prior.issue.severity])
        messages.set(id, { issue, active: trace.active, key });
    }
    function once(key, active) {
      const past = visited.get(key);
      if (past === true || past === false && !active) return false;
      visited.set(key, active);
      return true;
    }
    function versionSatisfies(version, requirement) {
      if (!requirement) return true;
      const compare = /^(>=|<=|!=|==|=|>|<)?\s*(\d+\.\d+\.\d+)$/.exec(requirement.trim());
      if (!compare || !/^\d+\.\d+\.\d+$/.test(version || '')) return undefined;
      const left = version.split('.').map(Number), right = compare[2].split('.').map(Number);
      const difference = left.reduce((value, part, index) => value || part - right[index], 0);
      return ({ '>=': difference >= 0, '<=': difference <= 0, '!=': difference !== 0,
        '==': difference === 0, '=': difference === 0, '>': difference > 0, '<': difference < 0 })[compare[1] || '='];
    }
    const target = 'STM32F103 Core ' + profile.core;
    const label = provider => provider.name + (provider.version ? ' ' + provider.version : '');
    function providerId(provider) { return provider.origin ? provider.origin + '/' + provider.id : 'embedded/' + provider.name; }
    function visitProvider(provider, trace) {
      const id = providerId(provider);
      if (!once('provider/' + id, trace.active && !trace.uncertainProvider)) return;
      const arch = provider.architectures || [];
      if (arch.length && !arch.includes('*') && !arch.includes('STM32')) {
        blockedProviders.add(id);
        emit('LIBRARY-ARCH', id, trace, 'error', 'Библиотека ' + label(provider) + ' имеет architectures=' +
          arch.join(',') + ', несовместимую с архитектурой stm32 (' + target + ').',
          'Выберите библиотеку с поддержкой stm32 и проверьте зависимости.');
        return;
      }
      if (provider.incompatibleReason) {
        blockedProviders.add(id);
        emit('LIBRARY-ARCH', id, trace, 'error', 'Библиотека ' + label(provider) + ' несовместима с ' + target +
          '. ' + provider.incompatibleReason, 'Требуется библиотека и сетевой транспорт, поддерживающие STM32; автоматическая замена отсутствует.');
        return;
      }
      if (!provider.reviewed && (!arch.includes('STM32') || provider.origin))
        emit('LIBRARY-UNCONFIRMED', id, trace, 'info', 'Библиотека ' + label(provider) + ' найдена' +
          (provider.origin ? ' в локальном каталоге' : ' во вложении UBI/UBL') + ', совместимость с ' + target +
          ' не подтверждена' + (arch.length ? ' (architectures=' + arch.join(',') + ')' : '') + '.',
          'Проверьте фактическую версию, реализацию для F103 и сборку зависимостей.');
      for (const entry of (provider.depends || '').split(/,(?![^()]*\))/).map(value => value.trim()).filter(Boolean)) {
        const match = /^([^()]+?)(?:\s*\(([^()]+)\))?$/.exec(entry);
        if (!match) {
          emit('LIBRARY-UNCONFIRMED', id + '/' + entry, trace, 'info', 'Не удалось разобрать зависимость ' + entry + ' библиотеки ' + label(provider) + '.',
            'Уточните поле depends в library.properties.');
          continue;
        }
        const name = match[1].trim(), candidates = libraryAudit.stm32DependencyProviders(name, bundled);
        const dependencyTrace = { ...trace, chain: [...trace.chain, name] };
        if (candidates.length !== 1) {
          emit(candidates.length ? 'LIBRARY-UNCONFIRMED' : 'LIBRARY-MISSING', 'depends/' + name, dependencyTrace, 'warning',
            candidates.length ? 'Несколько поставщиков зависимости ' + name + '.' : 'Зависимость ' + name + ' не найдена в проверенном каталоге и вложениях.',
            'Проверьте имя, фактическую версию и поставщика зависимости в FLProg.');
          continue;
        }
        const dependency = candidates[0], satisfied = versionSatisfies(dependency.version, match[2]);
        if (satisfied !== true)
          emit('LIBRARY-DEPENDENCY', id + '/' + name, dependencyTrace, 'warning',
            'Зависимость ' + label(dependency) + ': требование ' + match[2] +
              (satisfied === false ? ' не выполнено.' : ' не удалось подтвердить.'),
            'Сверьте версии и ограничение depends в library.properties.');
        visitProvider(dependency, dependencyTrace);
      }
      if (!provider.origin) for (const [path, entry] of libraryAudit.embeddedFiles(provider)) {
        if (/\.(?:c|cc|cpp|cxx|S)$/.test(path)) visitFile(provider, path, entry, { ...trace, includeState: undefined });
      }
    }
    function visitFile(provider, path, entry, trace) {
      if (!once('file/' + providerId(provider) + '/' + path, trace.active)) return;
      const code = new TextDecoder().decode(entry.bytes);
      const guard = headerGuard(code);
      const text = (guard && trace.includeState?.definitions.get(guard)?.defined !== true ? '#undef ' + guard + '\n' : '') + code;
      const local = inspect(text, profile, bundled, trace.includeState);
      embeddedUnits.push({ text, view: local, trace, path, provider });
      for (const directive of local.directives.filter(item => item.kind === 'include')) {
        const literal = includeLiteral(directive);
        if (!literal) continue;
        const name = literal[1] ?? literal[2];
        const chain = trace.chain.at(-1) === path ? trace.chain : [...trace.chain, path];
        const nested = { ...trace, active: trace.active && local.activePositions.has(directive.position), chain: [...chain, name],
          includeState: local.includeStates.get(directive.position) };
        const localPath = literal[2] && libraryAudit.relativeHeader(path, name);
        const localFile = localPath && libraryAudit.embeddedFiles(provider).get(localPath);
        if (localFile) visitFile(provider, localPath, localFile, nested);
        else visitHeader(name, nested, Boolean(literal[2]));
      }
    }
    function visitHeader(name, trace, quoted) {
      const found = libraryAudit.resolveSTM32(name, bundled);
      if (quoted && trace.chain.length === 1 && found.kind === 'installed')
        trace = { ...trace, uncertainProvider: true };
      if (trace.active) selectedHeaders.add(name);
      possibleHeaders.add(name);
      if (!once('header/' + name, trace.active && !trace.uncertainProvider)) return;
      if (found.kind === 'system') return;
      if (found.kind === 'missing' || found.kind === 'reference') {
        const missing = found.kind === 'missing';
        emit(missing ? 'LIBRARY-MISSING' : 'LIBRARY-UNCONFIRMED', name, trace, 'warning',
          '<' + name + '> ' + (missing ? 'не найден в проверенном каталоге STM32duino/FLProg и вложениях.' :
            'известен по архивному каталогу, наличие в текущем локальном каталоге не подтверждено.'),
          quoted ? 'Проверьте локальный файл и путь #include.' : 'Проверьте фактически установленную библиотеку и её публичный заголовок.');
        return;
      }
      if (found.kind === 'esp') {
        emit('LIBRARY-ARCH', name, trace, quoted ? 'warning' : 'error',
          '<' + name + '> относится к штатному API ESP32/ESP8266 и отсутствует в проверенной поставке ' + target + '.',
          'Используйте проверенный API STM32 либо предоставьте совместимую библиотеку; замена не выполняется.');
        return;
      }
      if (found.kind === 'ambiguous') {
        emit('LIBRARY-UNCONFIRMED', name, trace, 'warning', '<' + name + '> имеет несколько поставщиков: ' +
          found.providers.map(label).join(', ') + '.', 'Уточните фактический поставщик заголовка при сборке.');
        return;
      }
      const provider = found.providers[0];
      visitProvider(provider, trace);
      if (blockedProviders.has(providerId(provider))) return;
      if (provider.origin) {
        for (const dependency of libraryAudit.directDependencies(name, profile, bundled))
          visitHeader(dependency, { ...trace, chain: [...trace.chain, dependency] }, false);
      } else {
        const entry = libraryAudit.embeddedFiles(provider).get(name);
        if (entry) visitFile(provider, name, entry, trace);
      }
    }
    for (const directive of view.directives.filter(item => item.kind === 'include')) {
      const literal = includeLiteral(directive);
      if (!literal) continue;
      const name = literal[1] ?? literal[2];
      visitHeader(name, { offset: directive.position, active: view.activePositions.has(directive.position), chain: [name],
        includeState: view.includeStates.get(directive.position) }, Boolean(literal[2]));
    }
    return { issues: [...messages.values()].map(item => item.issue), selectedHeaders, possibleHeaders, embeddedUnits };
  }

  // Scoped API evidence uses the same Tree-sitter collector as ESP diagnostics.
  // The listed calls are ESP-only or have a confirmed incompatible STM32duino
  // declaration. No GPIO, raw register or STM32 timer-resource rules are here.
  const stm32ForeignFunctions = new Set(('ledcSetup ledcAttachPin ledcDetachPin ledcAttach ledcAttachChannel ledcDetach ledcWrite ledcWriteChannel ledcRead ledcWriteTone ledcWriteNote ledcChangeFrequency ledcFade ' +
    'timerBegin timerEnd timerStart timerStop timerRestart timerAttachInterrupt timerAttachInterruptArg timerDetachInterrupt timerAlarmWrite timerAlarmEnable timerAlarmDisable timerAlarm ' +
    'timer1_attachInterrupt timer1_detachInterrupt timer1_enable timer1_disable timer1_write timer1_read ' +
    'esp_now_init esp_now_deinit esp_now_send esp_now_add_peer esp_now_del_peer esp_now_register_send_cb esp_now_register_recv_cb esp_wifi_init esp_wifi_set_channel esp_deep_sleep_start xTaskCreatePinnedToCore hallRead touchRead').split(' '));
  const stm32ForeignTypes = new Set(['hw_timer_t', 'esp_now_peer_info_t', 'esp_now_recv_info_t', 'esp_now_send_info_t']);
  const stm32ApiCatalog = {
    'Arduino.h': { functions: [...stm32ForeignFunctions], callbacks: {},
      methods: { ESPClass: ['getEfuseMac', 'getChipId', 'deepSleep', 'restart', 'getFreeHeap', 'getSdkVersion'],
        HardwareSerial: ['begin'], Uart: ['begin', 'setPins'], ...Object.fromEntries([...stm32ForeignTypes].map(type => [type, []])) },
      objects: { ESP: 'ESPClass', Serial: 'Uart', Serial1: 'Uart', Serial2: 'Uart', Serial3: 'Uart' } },
    'Wire.h': { methods: { TwoWire: ['begin', 'setPins'] }, callbacks: {}, objects: { Wire: 'TwoWire', Wire1: 'TwoWire', Wire2: 'TwoWire' } },
    'SPI.h': { methods: { SPIClass: ['begin', 'setPins'] }, callbacks: {}, objects: { SPI: 'SPIClass', SPI1: 'SPIClass' } },
    'EEPROM.h': { methods: { EEPROMClass: ['begin', 'commit'] }, callbacks: {}, objects: { EEPROM: 'EEPROMClass' } },
    'HardwareTimer.h': { methods: { HardwareTimer: ['begin', 'attachInterrupt', 'setOverflow', 'setCaptureCompare'] }, callbacks: {} }
  };
  function stm32ApiDiagnostics(source, profile, view, libraries, bundled) {
    const issues = new Map();
    // Attached implementations can provide API names that do not belong to the
    // native core; do not infer their absence from the spelling alone.
    const embeddedSymbols = new Set();
    for (const unit of libraries.embeddedUnits)
      for (const token of cppTokens(maskNonCode(unit.view.possible))) embeddedSymbols.add(token.text);
    const uncertainProvider = libraries.issues.some(issue => ['PLATFORM-LIBRARY-MISSING', 'PLATFORM-LIBRARY-UNCONFIRMED'].includes(issue.code));
    function reason(use) {
      if (use.kind === 'function' && stm32ForeignFunctions.has(use.symbol) ||
          use.kind === 'class' && stm32ForeignTypes.has(use.owner) ||
          use.kind === 'method' && use.owner === 'ESPClass')
        return 'API относится к ESP32/ESP8266 и отсутствует в штатном STM32duino. Сверьте родной API STM32.';
      if (use.kind === 'object' && use.owner === 'HardwareSerial' && use.objectValue)
        return 'HardwareSerial — абстрактный базовый класс Arduino API; для собственного экземпляра STM32duino предоставляет Uart. Проверьте конструктор.';
      if (use.kind !== 'method' || !Number.isInteger(use.arity)) return '';
      if (['HardwareSerial', 'Uart'].includes(use.owner) && use.symbol === 'begin' && (use.arity < 1 || use.arity > 2))
        return 'HardwareSerial/Uart::begin принимает скорость и необязательную конфигурацию; для Uart RX/TX задаются через setRx/setTx до begin.';
      if (use.owner === 'Uart' && use.symbol === 'setPins')
        return 'У Uart нет ESP-метода setPins; используются setRx/setTx.';
      if (use.owner === 'TwoWire' && (use.symbol === 'setPins' || use.symbol === 'begin' && use.arity > 3))
        return 'TwoWire не имеет этой сигнатуры; проверьте setSDA/setSCL перед begin и перегрузки Wire.h.';
      if (use.owner === 'SPIClass' && (use.symbol === 'setPins' || use.symbol === 'begin' && use.arity > 1))
        return 'SPIClass::begin принимает ноль аргументов или SPIBusMode; выводы задаются setMISO/setMOSI/setSCLK/setSSEL.';
      if (use.owner === 'HardwareTimer' && (use.symbol === 'begin' ||
          use.symbol === 'attachInterrupt' && ![1, 2].includes(use.arity) ||
          use.symbol === 'setOverflow' && ![1, 2].includes(use.arity) ||
          use.symbol === 'setCaptureCompare' && ![2, 3].includes(use.arity)))
        return 'HardwareTimer не имеет этой сигнатуры: в 3.0.0 доступны attachInterrupt(callback) или (channel, callback), setOverflow(value[, format]), setCaptureCompare(channel, value[, format]); запуск через resume().';
      if (use.owner === 'EEPROMClass' && (use.symbol === 'commit' || use.symbol === 'begin' && use.arity !== 0))
        return 'EEPROM STM32duino не имеет ESP commit или begin(size). Сверьте адресную запись/update/put; begin без аргументов возвращает итератор.';
      return '';
    }
    function check(text, local, headers, confirmedHeaders, nested) {
      const actualHeaders = [...headers].filter(header => !bundled.has(header));
      const options = { implicitArduino: !bundled.has('Arduino.h'), board: profile.board, allOccurrences: true, includeResultType: true, apiCatalog: stm32ApiCatalog };
      const inspect = code => root.ino2ubiLibraryApiUsage.inspect(code, actualHeaders, options);
      const definite = new Set(inspect(local.definite).filter(use => use.confirmed).map(use => use.offset + '/' + use.symbol));
      for (const use of inspect(local.possible)) {
        if (!use.confirmed) continue;
        if (!nested && ((use.kind === 'function' && embeddedSymbols.has(use.symbol)) ||
            (stm32ForeignTypes.has(use.owner) || use.owner === 'ESPClass' || use.kind === 'object' && use.owner === 'HardwareSerial') && embeddedSymbols.has(use.owner))) continue;
        const detail = reason(use);
        if (!detail) continue;
        const active = definite.has(use.offset + '/' + use.symbol) && (!nested || nested.trace.active);
        // A library translation unit can declare a name in a separate header.
        // Such findings are advisory unless the sketch itself resolves the API.
        const headerConfirmed = use.headers.every(header => header === 'Arduino.h' || confirmedHeaders.has(header));
        const foreign = use.kind === 'function' || stm32ForeignTypes.has(use.owner) || use.owner === 'ESPClass';
        const severity = active && headerConfirmed && !nested && (!foreign || !uncertainProvider) ? 'error' : 'warning';
        const offset = nested ? nested.trace.offset : use.offset;
        const location = nested ? ' Вложенная библиотека ' + nested.provider.name + ', ' + nested.path +
          ', строка ' + text.slice(0, use.offset).split('\n').length + '.' : '';
        const key = (nested ? nested.provider.name + '/' + nested.path : 'sketch') + '/' + use.offset + '/' + use.symbol;
        issues.set(key, { code: 'PLATFORM-API', severity, offset, endOffset: nested ? undefined : use.endOffset,
          message: (!active ? 'Возможно активная ветвь. ' : '') + use.subject + ' — ' + (severity === 'error' ? 'API не поддерживается в STM32F103 Core ' : 'совместимость API не подтверждена для STM32F103 Core ') +
            profile.core + '. ' + detail + location, advice: 'Сверьте доступные объявления выбранного ядра и зависимости.',
          platformStatus: severity === 'error' ? 'incompatible' : 'review' });
      }
    }
    check(source, view, libraries.possibleHeaders, libraries.selectedHeaders);
    for (const unit of libraries.embeddedUnits) check(unit.text, unit.view, unit.view.dependencies, unit.view.confirmedDependencies, unit);
    return [...issues.values()];
  }

  // Confirm callback signatures from the active, attached library headers.
  function requiredCallbacks(usages, bundled, profile) {
    const cache = new Map();
    const canonical = params => parseFunctionParams(params).map(item => item.type.replace(/\s+/g, ''));
    function reachable(provider, header) {
      const key = provider.name + '/' + header;
      if (cache.has(key)) return cache.get(key);
      const files = libraryAudit.embeddedFiles(provider), visited = new Set(), texts = [];
      function visit(path) {
        if (visited.has(path) || !files.has(path)) return;
        visited.add(path);
        const source = new TextDecoder().decode(files.get(path).bytes);
        const guard = headerGuard(source);
        const active = inspect((guard ? '#undef ' + guard + '\n' : '') + source, profile).definite;
        texts.push(maskNonCode(active));
        for (const name of cppIncludeHeaders(active))
          visit(files.has(name) ? name : libraryAudit.relativeHeader(path, name));
      }
      visit(header);
      const result = texts.join('\n');
      cache.set(key, result);
      return result;
    }
    return usages.flatMap(use => {
      if (!use.confirmed || !use.callbackBound || !use.owner || !/^\w+$/.test(use.callback)) return [];
      const header = use.headers[0], providers = bundled.get(header);
      if (providers?.size !== 1) return [];
      const provider = [...providers][0];
      if (!provider.architectures?.length || excludesArchitecture(provider.architectures, profile.board)) return [];
      const source = reachable(provider, header);
      const classes = [...source.matchAll(new RegExp('^\\s*class\\s+' + use.owner +
        '\\b\\s*(?:final\\b\\s*)?(?::[^;{]*)?\\{', 'gm'))];
      if (classes.length !== 1) return [];
      const start = classes[0].index + classes[0][0].length;
      let depth = 1, end = start;
      for (; end < source.length && depth; end++) {
        if (source[end] === '{') depth++;
        if (source[end] === '}') depth--;
      }
      if (depth) return [];
      const methods = [...source.slice(start, end).matchAll(new RegExp('\\b' + use.symbol +
        '\\s*\\(\\s*(?:\\w+::)*(\\w+)\\s+\\w+\\s*\\)', 'g'))];
      if (methods.length !== 1) return [];
      const alias = methods[0][1];
      const signatures = [...source.matchAll(new RegExp('\\btypedef\\s+std::function\\s*<\\s*void\\s*\\(([^()]*)\\)\\s*>\\s*' + alias + '\\s*;', 'g'))];
      if (signatures.length !== 1) return [];
      return [{ name: use.callback, types: canonical(signatures[0][1]) }];
    });
  }

  function analyze(source, parsed, profile, settings = {}, view = inspect(source, profile)) {
    const stm32 = profile.board === 'STM32F103';
    const stm32Bundled = stm32 ? libraryAudit.embeddedHeaders(settings.embeddedLibraries) : null;
    if (stm32 && stm32Bundled.providers.length) view = inspect(source, profile, stm32Bundled);
    const { definite, possible, dependencies, confirmedDependencies, issues, directives, activePositions } = view;
    const is8266 = profile.board === 'ESP8266';
    const esp32v2 = profile.board === 'ESP32' && profile.core.startsWith('2.');
    const claims = [];
    const report = [...issues, ...root.ino2ubiCStringCheck.inspect(source, profile,
      { definite, completeScope: settings.dependencyScopeComplete, legacyStringParameters: settings.legacyStringParameters })];
    if (stm32) report.push(...root.ino2ubiCppWarnings.inspect(source, { definite, allowRemoval: settings.dependencyScopeComplete,
      ...settings.cppWarnings }));
    const hardware = root.ino2ubiStm32Resources.analyze(source, parsed, profile, settings, view);
    report.push(...hardware.issues);
    if (stm32) {
      const libraries = stm32LibraryDiagnostics(source, profile, view, stm32Bundled);
      report.push(...libraries.issues, ...stm32ApiDiagnostics(source, profile, view, libraries, stm32Bundled));
      return { issues: report.map(issue => ({ ...issue, source })), claims: hardware.claims, libraryReplacements: [],
        controllerGroup: profile.controllerGroup };
    }
    function add(code, offset, severity, message, advice, extra) {
      report.push({ code: 'PLATFORM-' + code, offset, severity, message, advice, ...extra });
    }
    if (settings.dependencyScopeComplete) {
      for (const missing of libraryAudit.missingStorage(source, profile))
        add('MISSING-DEPENDENCY', missing.offset, 'error', 'Для ' + missing.object + ' отсутствует <' + missing.header + '>.',
          'Подключите нативный заголовок <' + missing.header + '> в начале скетча.');
    }
    const includes = directives.filter(d => d.kind === 'include');
    const bundled = libraryAudit.embeddedHeaders(settings.embeddedLibraries);
    const compatibleSystemHeader = header => {
      const entry = libraryAudit.replacementCatalog[header];
      return !profile.experimental && entry?.category === 'system' && !bundled.has(header) && entry.platforms.includes(profile.board);
    };
    const bundledAt = new Map(includes.flatMap(directive => {
      const header = headerOf(directive);
      return bundled.has(header) ? [[directive.position, header]] : [];
    }));
    const hasBundleMismatch = header => {
      const providers = bundled.get(header);
      return providers?.size === 1 && excludesArchitecture([...providers][0].architectures, profile.board);
    };
    const runBoard = code => {
      const state = code === source && parsed ? parsed : { ...parsed, functions: parseFunctions(code) };
      return is8266 ? root.ino2ubiEsp8266.check(code, state, settings) :
        root.ino2ubiEsp32.checkEsp32Core(code, state, profile.core, { preprocessed: true, bundledHeaders: new Set(bundled.keys()) });
    };
    const active = runBoard(definite);
    const candidates = definite === possible ? active : runBoard(possible);
    const definiteFindingOffsets = new Set(active.positions?.values() || []);
    const legacyAdvice = 'Сверьте сигнатуру или заголовок с выбранным Arduino Core и проверьте активные определения.';
    const nativeHeaders = new Map(Object.entries({
      'ESP8266WiFi.h': 'WiFi.h', 'ESP8266WebServer.h': 'WebServer.h', 'ESP8266HTTPClient.h': 'HTTPClient.h',
      'ESP8266mDNS.h': 'ESPmDNS.h', 'ESP8266httpUpdate.h': 'HTTPUpdate.h', 'espnow.h': 'esp_now.h'
    }));
    const handledWifiHeader = !is8266 && cppIncludeHeaders(possible).includes('ESP8266WiFi.h');
    for (const [messages, severity] of [[candidates.errors, 'error'], [candidates.warnings, 'warning']]) {
      for (const message of new Set([...messages, ...(severity === 'error' ? active.errors : active.warnings)])) {
        if (/без (?:#include|явного #include)|но нет явного #include/.test(message)) continue;
        if (handledWifiHeader && /^Обнаружен код ESP8266/.test(message)) continue;
        const certain = (severity === 'error' ? active.errors : active.warnings).includes(message);
        const located = diagnostic.locate(certain ? definite : possible, message);
        const code = /\[(ESP8266-[A-Z-]+)\]/.exec(message)?.[1] || 'PLATFORM-API';
        const offset = (certain ? active : candidates).positions?.get(message) ?? located.offset;
        if (profile.experimental && !certain && definiteFindingOffsets.has(offset)) continue;
        const suppliedHeader = code === 'ESP8266-LIBRARY' ? bundledAt.get(offset) :
          /^#include <([^>]+)>: заголовок Core 3\.x отсутствует/.exec(message)?.[1];
        if (bundled.has(suppliedHeader)) {
          if (severity === 'error' && !hasBundleMismatch(suppliedHeader)) {
            add('LIBRARY', offset, 'info', 'Заголовок ' + suppliedHeader + ' есть во вложенной библиотеке. Его совместимость с ' +
              profile.board + ' требует проверки.', 'Проверьте выбранную библиотеку и её API в FLProg.',
              { platformStatus: 'review' });
          }
          continue;
        }
        const recommendation = (certain ? active : candidates).advice?.get(message);
        const description = recommendation && message.endsWith(' ' + recommendation) ?
          message.slice(0, -recommendation.length - 1) : message;
        report.push({ code, offset, severity: !certain && severity === 'error' ? 'warning' : severity,
          message: !certain && severity === 'error' ? 'Возможно активная ветвь. ' + description : description,
          advice: recommendation || located.advice || legacyAdvice,
          platformStatus: severity === 'error' ? (certain ? 'incompatible' : 'review') : undefined });
      }
    }
    const api = root.ino2ubiFlprogApiAudit.analyze(definite, { ...profile, dependencies });
    const contexts = includeContexts(source, activePositions);
    const headers = libraryAudit.analyze(includes.map(d => d.raw), {
      targetProfile: profile.id, contexts: includes.map(d => contexts.get(d.position)), bundled
    });
    for (const message of new Set(api.warnings)) {
      const located = diagnostic.locate(possible, message);
      report.push({ code: 'PLATFORM-LIBRARY', severity: 'warning', offset: located.offset,
        message, advice: located.advice || 'Сверьте установленную библиотеку и её настройки в FLProg 9.8.7.' });
    }
    for (const { message, index } of headers.reports)
      add('LIBRARY', includes[index].position, 'warning', message, 'Сверьте заголовок и настройки библиотек в FLProg 9.8.7.',
        /^Заголовок /.test(message) ? { platformStatus: 'review' } : undefined);
    for (const { index, name, embedded, compatibility, analog, headers: analogHeaders, limits } of profile.experimental ? [] : headers.replacementReports) {
      const include = includes[index];
      const note = embedded ? ' Заголовок есть во вложении UBI/UBL.' : '';
      const label = compatibility === 'keep' ? 'Стандартный заголовок' :
        compatibility === 'optional' ? 'Дополнительный родной API' : 'Функциональный аналог для переноса вручную';
      add(name === 'PubSubClient.h' ? 'MQTT' : 'LIBRARY-ALTERNATIVE', include.position + include.source.indexOf('#'),
        'info', label + ' для <' + name + '> (' + profile.board + ')' + (analog ? ' — ' + analog : '') + '.' + note,
        (analogHeaders.length ? analogHeaders.map(header => '<' + header + '>').join(', ') + '. ' : '') + limits,
        { libraryNotice: compatibleSystemHeader(name) ? 'compatible' : 'alternative', libraryHeaders: [name] });
    }
    for (const message of api.infos.filter(item => /^Используется .+нет явного #include/.test(item))) {
      const located = diagnostic.locate(definite, message);
      add('LIBRARY', located.offset, 'info', message, located.advice);
    }
    const clean = maskCppDirectives(maskNonCode(possible), directives);
    const certainCode = maskNonCode(definite);
    const certainAt = offset => /\S/.test(certainCode[offset] || '');
    const mismatches = new Map();
    const recordMismatch = (provider, directive, header, confirmed) => {
      const previous = mismatches.get(provider);
      if (!previous || (confirmed && !previous.confirmed)) mismatches.set(provider, { directive, header, confirmed });
    };
    for (const directive of directives) {
      const literal = includeLiteral(directive);
      const header = literal?.[1] ?? literal?.[2];
      const providers = bundled.get(header);
      if (!is8266 && nativeHeaders.has(header)) {
        const verified = certainAt(directive.position + directive.source.indexOf('#')) && /<[^>]+>/.test(directive.raw);
        const offset = directive.position + directive.source.indexOf('#');
        if (!providers) {
          add('LIBRARY', offset, verified ? 'error' : 'warning',
            header + ' относится к ESP8266 и отсутствует в штатных библиотеках ESP32 Core ' + profile.core + '.',
            'Проверьте <' + nativeHeaders.get(header) + '> и соответствующие сигнатуры ESP32.',
            { platformStatus: verified ? 'incompatible' : 'review' });
        } else if (!hasBundleMismatch(header)) {
          add('LIBRARY', offset, 'info', 'Заголовок ' + header + ' есть во вложенной библиотеке. Его совместимость с ESP32 требует проверки.',
            'Проверьте выбранную библиотеку и её API в FLProg.', { platformStatus: 'review' });
        }
      }
      const provider = providers?.size === 1 ? [...providers][0] : undefined;
      const architectures = provider?.architectures;
      if (excludesArchitecture(architectures, profile.board)) {
        const confirmed = activePositions.has(directive.position) && literal[1] !== undefined;
        recordMismatch(provider, directive, header, confirmed);
      }
    }
    const { activeTransports, clientTransports } =
      transportDiagnostics(includes, activePositions, headers, bundled, profile, add, recordMismatch);
    if (profile.id === 'esp32-arduino-3.3.11')
      reviewAsync3311(includes, activePositions, headers, bundled, clientTransports, add, profile);
    const implicitArduino = !includes.some(d => activePositions.has(d.position) && includeLiteral(d)?.[2] === 'Arduino.h') &&
      !bundled.has('Arduino.h');
    const apiKinds = { class: 'Класс или тип', object: 'Объект', function: 'Функция', method: 'Метод' };
    const headersWithApi = [...headers.replacementReports.map(item => item.name), ...activeTransports];
    const uncertainHeaders = headers.includes.filter(item => item.status === 'ambiguous').map(item => item.name);
    for (const [header, providers] of bundled) if (providers.size > 1) uncertainHeaders.push(header);
    if (bundled.has('Arduino.h')) uncertainHeaders.push('Arduino.h');
    const comparisons = root.ino2ubiLibraryApiCompatibility;
    const usages = root.ino2ubiLibraryApiUsage.inspect(definite, headersWithApi,
      { implicitArduino, board: profile.board, uncertainHeaders });
    report.push(...root.ino2ubiCppWarnings.inspect(source, { definite, allowRemoval: settings.dependencyScopeComplete,
      ...settings.cppWarnings, requiredCallbacks: requiredCallbacks(usages, bundled, profile) }));
    for (const use of profile.experimental ? [] : usages) {
      const provenance = use.headers.map(header => '<' + header + '>').join(', ');
      const callback = use.callback ? ' Зарегистрированный обработчик — ' + use.callback + '.' : '';
      const comparison = comparisons.compare(use, profile);
      report.push({ code: 'PLATFORM-LIBRARY-API', severity: 'info', offset: use.offset, endOffset: use.endOffset,
        message: apiKinds[use.kind] + ' ' + use.subject + ' — ' +
          (use.confirmed ? provenance + '.' + callback : 'принадлежность к ' + provenance + ' не подтверждена.'),
        advice: comparisons.labels[comparison.status] + (comparison.native ? ' — ' + comparison.native : '') +
          (comparison.detail ? '. ' + comparison.detail : '.'),
        comparison, libraryNotice: use.headers.every(compatibleSystemHeader) ? 'compatible' : 'api', libraryHeaders: use.headers });
    }
    const replacementRules = root.ino2ubiLibraryReplacementRules;
    const directHeaders = new Set(headers.replacementReports.map(item => item.name));
    const plannedHeaders = new Set([
      ...headers.includes.map(item => item.name), ...activeTransports, ...usages.flatMap(use => use.headers)
    ]);
    const libraryReplacements = (profile.experimental ? [] : [...plannedHeaders]).filter(header => Object.hasOwn(replacementRules.rules, header))
      .map(header => {
        const transport = clientTransports.get(transportClients.get(header));
        const dependencyHeaders = transport ? [transport] : [];
        const attachmentLibraries = [...new Set([header, ...dependencyHeaders].flatMap(name =>
          Array.from(bundled.get(name) || [], provider => provider.name)))];
        return {
          ...replacementRules.assess(header, profile, {
            usages, directInclude: directHeaders.has(header),
            hasAttachments: Boolean(settings.libraryAttachmentCount || settings.embeddedLibraries?.length)
          }),
          directInclude: directHeaders.has(header), dependencyHeaders, attachmentLibraries,
          hideFromPreview: libraryAudit.replacementCatalog[header]?.category === 'system',
          manualOnly: ![...mismatches.values()].some(item => item.header === header && item.confirmed)
        };
      });
    for (const [{ name, architectures }, { directive, header, confirmed }] of mismatches) {
      const { position } = directive;
      if (report.some(issue => issue.severity === 'error' &&
          (issue.offset === position || issue.offset === position + directive.source.indexOf('#')))) continue;
      add('LIBRARY-ARCH', position, confirmed ? 'warning' : 'info',
        (confirmed ? '' : 'Если заголовок <' + header + '> подключится из вложенного архива, ') +
        'библиотека «' + name + '» не заявляет ' + profile.board + ' в architectures (' + architectures.join(', ') + ').',
        'Сверьте запись architectures, активную ветку и библиотеку, которую выбирает Arduino.',
        { platformStatus: confirmed ? 'adapt' : 'review' });
    }

    const globals = parsed?.functions || parseFunctions(possible);
    const macros = new Set(directives.map(d => cppMacroDefinition(d.raw)?.name));
    const gpio = /\b(pinMode|digitalWrite|digitalRead|analogWrite|analogRead|analogSetPinAttenuation|attachInterrupt(?:Arg)?|ledcAttachPin|ledcSetup|analogWriteFreq|analogWriteRange|timerBegin|timer1_(?:enable|attachInterrupt)|initFlprogSystemTimer)\s*\(\s*(?:digitalPinToInterrupt\s*\(\s*(\d+)\s*\)|(\d+)(?:[uUlL]*)(?=\s*[,\)]))?/g;
    let match;
    while ((match = gpio.exec(clean))) {
      const [, fn, interruptPin, literal] = match;
      if (Object.hasOwn(globals, fn) || macros.has(fn) || /[.:>]\s*$/.test(clean.slice(Math.max(0, match.index - 12), match.index))) continue;
      const pin = Number(interruptPin ?? literal ?? NaN);
      if (is8266 && fn === 'analogRead' && Number.isFinite(pin) && pin !== 0 && pin !== 17)
        add('ADC', match.index, 'warning', 'ESP8266 Core читает внешний ADC через A0 (GPIO17, также поддерживается номер 0).',
          'Используйте A0 и проверьте допустимое входное напряжение конкретной платы.');
      const gpioCall = /^(?:pinMode|digital(?:Write|Read)|analogWrite|attachInterrupt)/.test(fn);
      if (is8266 && gpioCall && pin >= 6 && pin <= 11)
        add('GPIO', match.index, 'warning', 'GPIO ' + pin + ' может быть занят интерфейсом flash ESP8266.',
          'Сверьте схему модуля и разводку платы; выберите доступный GPIO.');
      if (is8266 && /^attachInterrupt/.test(fn) && pin >= 16)
        add('ISR', match.index, 'warning', 'Core ESP8266 регистрирует GPIO ISR только для номеров меньше 16.',
          'Выберите подходящий GPIO и используйте короткий обработчик с IRAM_ATTR.');
      if (is8266 && fn === 'pinMode' && Number.isFinite(pin) && pin !== 16 &&
          /^\s*,\s*INPUT_PULLDOWN_16\b/.test(clean.slice(gpio.lastIndex)))
        add('GPIO', match.index, 'warning', 'Режим INPUT_PULLDOWN_16 предназначен для GPIO16.',
          'Выберите GPIO16 или используйте внешнюю подтяжку для нужного GPIO.');
      if (!is8266 && fn === 'analogSetPinAttenuation')
        add('ADC', match.index, 'info', 'Опции ADC и назначение ADC1/ADC2 зависят от выбранного SoC.',
          'Сверьте карту ADC платы и ограничения ADC2 при работе Wi-Fi.');
      if (is8266 && ['analogWriteFreq', 'analogWriteRange'].includes(fn))
        add('PWM', match.index, settings.multiple ? 'warning' : 'info',
          fn + '() задаёт общие параметры PWM ESP8266.',
          'Согласуйте диапазон и частоту между блоками, которые вызывают analogWrite().');
      if (!certainAt(match.index)) continue;
      if (fn === 'initFlprogSystemTimer' && !/^(?:nullptr|NULL)\s*\)/.test(clean.slice(gpio.lastIndex)))
        claims.push({ key: is8266 ? 'timer1' : esp32v2 ? 'timer:0' : 'timer:flprog-system', offset: match.index,
          name: is8266 ? 'timer1' : esp32v2 ? 'аппаратный таймер 0' : 'системный таймер FLProg' });
      if (is8266 && fn.startsWith('timer1_')) claims.push({ key: 'timer1', offset: match.index, name: 'timer1', native: true });
      if (esp32v2 && fn === 'timerBegin' && Number.isFinite(pin)) claims.push({ key: 'timer:' + pin, offset: match.index, name: 'аппаратный таймер ' + pin });
      if (esp32v2 && fn === 'ledcAttachPin' && Number.isFinite(pin)) {
        const channel = /^\s*,\s*(\d+)[uUlL]*\s*\)/.exec(clean.slice(gpio.lastIndex))?.[1];
        if (channel !== undefined) claims.push({ key: 'ledc:' + Number(channel), offset: match.index, name: 'канал LEDC ' + Number(channel), pin });
      }
      if (esp32v2 && fn === 'ledcSetup' && Number.isFinite(pin))
        claims.push({ key: 'ledc-setup:' + pin, offset: match.index, name: 'настройка канала LEDC ' + pin });
      if (/^attachInterrupt/.test(fn) && Number.isFinite(pin)) claims.push({ key: 'isr:' + pin, offset: match.index, name: 'прерывание GPIO ' + pin });
    }
    if (dependencies.has('flprogInternalEEPROM.h')) {
      for (const object of clean.matchAll(/\bFLProgInternalEEPROM\s+([A-Za-z_]\w*)\s*(?=[;=(])/g)) {
        const init = new RegExp('\\b' + object[1] + '\\s*\\.\\s*begin\\s*\\(', 'g');
        for (const call of clean.matchAll(init)) {
          add('EEPROM', call.index, 'info', 'FLProgInternalEEPROM.begin() работает с глобальным EEPROM ядра.',
            'Согласуйте размер, адреса и вызовы commit() у всех владельцев хранилища.');
          if (certainAt(call.index)) claims.push({ key: 'EEPROM', offset: call.index, name: 'EEPROM' });
        }
      }
    }
    const calls = /\b(WiFi|EEPROM|LittleFS|SPIFFS|ESP)\s*\.\s*(begin|format|deepSleep(?:Instant)?|setSleepMode|mode|softAP)\s*\(/g;
    for (const call of clean.matchAll(calls)) {
      const [, object, method] = call;
      const at = call.index;
      if (certainAt(at) && ((method === 'begin' && object !== 'ESP') || (object === 'WiFi' && ['mode', 'softAP'].includes(method))))
        claims.push({ key: object, offset: at, name: object });
      if (object === 'EEPROM' && method === 'begin' && /^\s*0[uUlL]*\s*\)/.test(clean.slice(at + call[0].length)))
        add('EEPROM', at, 'warning', 'EEPROM.begin(0) не выделяет полезную область хранения.',
          'Передайте ненулевой размер и согласуйте диапазон адресов с остальными блоками FLProg.');
      if (['LittleFS', 'SPIFFS'].includes(object) && (method === 'format' ||
          (!is8266 && method === 'begin' && /^\s*true\b/.test(clean.slice(at + call[0].length)))))
        add('FILESYSTEM', at, 'warning', 'При этом вызове файловая система может быть отформатирована.',
          'Проверьте тип раздела и сохранность данных. Вызывайте форматирование только по явному решению.');
      if (object === 'ESP' && method.startsWith('deepSleep'))
        add('SLEEP', at, 'warning', 'Глубокий сон останавливает выполнение всей схемы FLProg.',
          is8266 ? 'Проверьте цепь GPIO16–RST, время пробуждения и сохранение состояния блоков.' :
            'Настройте источники пробуждения для выбранного SoC и сохраните нужное состояние блоков.');
      if (esp32v2 && object === 'WiFi' && method === 'setSleepMode')
        add('WIFI', at, 'warning', 'В штатном WiFi ESP32 Core 2.0.17 используется setSleep().',
          'Сверьте режим энергосбережения с WiFiGeneric.h. Аргументы напрямую не переносите.',
          { platformStatus: certainAt(at) ? 'adapt' : 'review' });
    }
    if (!is8266) {
      for (const call of clean.matchAll(/\besp_(?:deep_sleep(?:_start)?|light_sleep_start)\s*\(/g))
        add('SLEEP', call.index, 'warning', 'ESP-IDF переводит в сон весь контроллер, включая остальные блоки.',
          'Проверьте источники пробуждения и жизненный цикл соединений и хранилищ всей схемы.');
    }
    const nativeHttp = confirmedDependencies.has('ESP8266HTTPClient.h');
    if (is8266 && dependencies.has('ESP8266HTTPClient.h') && !/\b(?:struct|class|using)\s+HTTPClient\b/.test(clean)) {
      for (const object of clean.matchAll(/\bHTTPClient\s+([A-Za-z_]\w*)\s*;/g)) {
        const uses = new RegExp('\\b' + object[1] + '\\s*\\.\\s*begin\\s*\\(', 'g');
        for (const call of clean.matchAll(uses)) {
          // A literal URL alone selects the obsolete overload. Keep scoped or
          // external aliases advisory, since this check cannot resolve C++ names.
          const tail = possible.slice(call.index + call[0].length);
          if (/^\s*"(?:[^"\\]|\\.)*"\s*\)/.test(tail))
            add('HTTP', call.index, 'warning', 'В ESP8266 begin(url) объявлен устаревшим' + (nativeHttp ? ' в подключённом HTTPClient.' : ' в штатном HTTPClient.'),
              'Для штатного класса передайте долгоживущий WiFiClient или WiFiClientSecure как первый аргумент.',
              { platformStatus: certainAt(call.index) ? 'adapt' : 'review' });
        }
      }
    }
    if (dependencies.has('service/flprogNetworkMqttClient.h')) {
      const mqtt = /\bFLProgNetworkMqttClient\b/.exec(clean);
      if (mqtt && !profile.experimental) add('MQTT', mqtt.index, 'info', 'Класс MQTT доступен через подтверждённую цепочку заголовков FLProg_Network.',
        'Проверьте регистрацию транспорта и цикл опроса по API FLProg 9.8.7.', { libraryNotice: 'compatible' });
    }
    const prior = new Map();
    for (const claim of claims) {
      const first = prior.get(claim.key);
      if (first && ((claim.key.startsWith('ledc:') && claim.pin !== first.pin) ||
          (claim.key === 'timer1' && claim.native !== first.native) ||
          /^(?:timer:|isr:|ledc-setup:|EEPROM$)/.test(claim.key))) {
        add('RESOURCE', claim.offset, 'warning', claim.name + ' используется повторно (первый вызов на строке ' +
          (source.slice(0, first.offset).split('\n').length) + ').',
          'Проверьте, могут ли вызовы выполниться одновременно. Назначьте одного владельца либо разнесите ресурсы.');
      }
      if (!first) prior.set(claim.key, claim);
    }
    return { issues: report.map(issue => ({ ...issue, source })), claims: [...prior.values()], libraryReplacements };
  }

  root.ino2ubiPlatformCompatibility = Object.freeze({ supported, inspect, analyze });
})(window);
