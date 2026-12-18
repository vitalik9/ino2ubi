/* Platform preflight for the two FLProg 9.8.7 reference profiles. */
(function (root) {
  'use strict';

  const supported = profile => ['esp32-arduino-2.0.17', 'esp8266-arduino-3.1.2'].includes(profile?.id);
  const gap = text => text.replace(/[^\r\n]/g, ' ');
  const conditional = /^(?:if|ifdef|ifndef|elif|elifdef|elifndef|else|endif)$/;
  const includeLiteral = directive => /^#\s*include\s*(?:<([^>\r\n]+)>|"([^"\r\n]+)")\s*$/.exec(directive.raw);
  const headerOf = directive => {
    const literal = includeLiteral(directive);
    return literal?.[1] ?? literal?.[2];
  };
  const macroNames = ['RT_HW_CORE_ESP32', 'RT_HW_CORE_ESP8266', 'RT_HW_ESP32_CORE_V2', 'RT_HW_ESP32_CORE_V3'];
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

  function inspect(source, profile) {
    const is8266 = profile.board === 'ESP8266';
    const libraryMacros = new Map(macroNames.map((name, i) => [name, {
      defined: i === (is8266 ? 1 : 0) || (!is8266 && i === 2),
      value: i === (is8266 ? 1 : 0) || (!is8266 && i === 2) ? undefined : 0
    }]));
    for (const name of ['RT_HW_CORE_CODE', 'RT_HW_ARCH_CODE'])
      libraryMacros.set(name, { defined: true, value: is8266 ? 400 : 500 });
    const { valid, ranges } = root.ino2ubiPlatformDetection.branchRanges(source, profile, {
      includeMacros: directive => libraryAudit.dependencies([headerOf(directive)]).has('RT_HW_BASE.h') ? libraryMacros : []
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
    const dependencies = libraryAudit.dependencies(cppIncludeHeaders(possible));
    const confirmedDependencies = libraryAudit.dependencies(cppIncludeHeaders(definite));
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
    return { definite, possible, dependencies, confirmedDependencies, issues, directives, activePositions };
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
    const guard = /^#\s*ifndef\s+(\w+)\s*$/.exec(opening?.raw || '')?.[1];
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
    if (matched.length) {
      const names = matched.map(([client]) => client === 'async-mqtt-client' ? 'AsyncMqttClient' : client);
      add('TRANSPORT', Math.min(...matched.map(([, use]) => use.position)), 'info',
        'Для ' + profile.board + ' проверенный транспорт ' + names.join(' и ') + ' — ' + expected + '.',
        'Оставьте выбор транспорта библиотеке и сверьте фактически подключённый вариант.',
        { libraryNotice: 'compatible' });
    }
    return { activeTransports, clientTransports: new Map(matched.map(([client, use]) => [client, use.transport])) };
  }

  function analyze(source, parsed, profile, settings = {}, view = inspect(source, profile)) {
    const { definite, possible, dependencies, confirmedDependencies, issues, directives, activePositions } = view;
    const is8266 = profile.board === 'ESP8266';
    const claims = [];
    const report = [...issues, ...root.ino2ubiCStringCheck.inspect(source, profile,
      { definite, completeScope: settings.dependencyScopeComplete, legacyStringParameters: settings.legacyStringParameters })];
    report.push(...root.ino2ubiCppWarnings.inspect(source, { definite, allowRemoval: settings.dependencyScopeComplete,
      ...settings.cppWarnings }));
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
      return entry?.category === 'system' && !bundled.has(header) && entry.platforms.includes(profile.board);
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
        root.ino2ubiEsp32.checkEsp32Core2017(code, state);
    };
    const active = runBoard(definite);
    const candidates = definite === possible ? active : runBoard(possible);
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
        report.push({ code, offset, severity: !certain && severity === 'error' ? 'warning' : severity,
          message: !certain && severity === 'error' ? 'Возможно активная ветвь. ' + message : message,
          advice: located.advice || legacyAdvice,
          platformStatus: severity === 'error' ? (certain ? 'incompatible' : 'review') : undefined });
      }
    }
    const api = root.ino2ubiFlprogApiAudit.analyze(definite, { board: profile.board, dependencies });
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
    for (const { index, name, embedded, compatibility, analog, headers: analogHeaders, limits } of headers.replacementReports) {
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
            header + ' относится к ESP8266 и отсутствует в штатных библиотеках ESP32 Core 2.0.17.',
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
    for (const use of usages) {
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
    const libraryReplacements = [...plannedHeaders].filter(header => Object.hasOwn(replacementRules.rules, header))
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
          hideFromPreview: libraryAudit.replacementCatalog[header]?.category === 'system'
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
        claims.push({ key: is8266 ? 'timer1' : 'timer:0', offset: match.index, name: is8266 ? 'timer1' : 'аппаратный таймер 0' });
      if (is8266 && fn.startsWith('timer1_')) claims.push({ key: 'timer1', offset: match.index, name: 'timer1', native: true });
      if (!is8266 && fn === 'timerBegin' && Number.isFinite(pin)) claims.push({ key: 'timer:' + pin, offset: match.index, name: 'аппаратный таймер ' + pin });
      if (!is8266 && fn === 'ledcAttachPin' && Number.isFinite(pin)) {
        const channel = /^\s*,\s*(\d+)[uUlL]*\s*\)/.exec(clean.slice(gpio.lastIndex))?.[1];
        if (channel !== undefined) claims.push({ key: 'ledc:' + Number(channel), offset: match.index, name: 'канал LEDC ' + Number(channel), pin });
      }
      if (!is8266 && fn === 'ledcSetup' && Number.isFinite(pin))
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
      if (!is8266 && object === 'WiFi' && method === 'setSleepMode')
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
      if (mqtt) add('MQTT', mqtt.index, 'info', 'Класс MQTT доступен через подтверждённую цепочку заголовков FLProg_Network.',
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
