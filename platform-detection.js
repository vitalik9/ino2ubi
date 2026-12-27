/* Read-only platform inference. An uncertain branch never rules a profile out. */
(function (root) {
  'use strict';

  const profiles = ARDUINO_PROFILES;
  const family = board => profiles.filter(profile => profile.board === board);
  const esp8266 = family('ESP8266');
  const esp32 = family('ESP32');
  const stm32 = family('STM32F103');
  const esp32v2 = esp32.filter(profile => profile.core.startsWith('2.'));
  const esp32v3 = esp32.filter(profile => profile.core.startsWith('3.'));
  const headers = new Map();
  function register(map, candidates, names) {
    for (const name of names.split(' ')) map.set(name, candidates);
  }
  register(headers, esp8266, 'ESP8266WiFi.h ESP8266WebServer.h ESP8266HTTPClient.h ESP8266httpUpdate.h ESP8266mDNS.h ESP8266HTTPUpdateServer.h ESPAsyncTCP.h espnow.h user_interface.h');
  register(headers, esp32, 'WiFi.h WebServer.h HTTPClient.h ESPmDNS.h Preferences.h AsyncTCP.h esp_now.h esp_wifi.h esp_task_wdt.h driver/ledc.h freertos/FreeRTOS.h BLEDevice.h BluetoothSerial.h ETH.h SD_MMC.h');
  register(headers, esp32v3, 'Network.h NetworkClient.h NetworkClientSecure.h NetworkServer.h NetworkUdp.h NetworkUDP.h ESP_I2S.h ESP32_NOW.h Zigbee.h Matter.h');

  const types = new Map(), calls = new Map();
  register(types, esp8266, 'ESP8266WebServer ESP8266WiFiClass WiFiEventHandler WiFiEventStationModeGotIP WiFiEventStationModeDisconnected');
  register(types, esp32, 'hw_timer_t esp_now_peer_info_t');
  register(types, esp32v3, 'esp_now_recv_info_t esp_now_send_info_t esp_task_wdt_config_t NetworkClient NetworkClientSecure NetworkInterface NetworkServer NetworkUDP');
  register(calls, esp8266, 'analogWriteFreq analogWriteRange timer1_attachInterrupt timer1_enable timer1_write');
  register(calls, esp32, 'ledcWrite ledcRead ledcWriteTone touchRead dacWrite xTaskCreatePinnedToCore esp_wifi_init');
  register(calls, esp32v2, 'ledcSetup ledcAttachPin ledcDetachPin timerAlarmWrite timerAlarmEnable timerAlarmDisable hallRead');
  register(calls, esp32v3, 'ledcAttach ledcAttachChannel ledcWriteChannel ledcDetach ledcFade timerAlarm rgbLedWrite esp_task_wdt_reconfigure');
  const callArity = new Map([
    ['timerBegin', new Map([[3, esp32v2], [1, esp32v3]])],
    ['timerAttachInterrupt', new Map([[3, esp32v2], [2, esp32v3]])],
    ['esp_now_add_peer', new Map([[5, esp8266], [1, esp32]])]
  ]);
  const receiverCalls = new Map([
    ['WiFi.onStationModeGotIP', esp8266], ['WiFi.onStationModeDisconnected', esp8266],
    ['WiFi.onStationModeConnected', esp8266], ['ESP.getChipId', esp8266], ['ESP.getEfuseMac', esp32]
  ]);
  const conditional = /^(?:if|ifdef|ifndef|elif|elifdef|elifndef|else|endif)$/;
  const neg = value => value === undefined ? undefined : !value;
  const and = (a, b) => a === false || b === false ? false : a === true && b === true ? true : undefined;
  const or = (a, b) => a === true || b === true ? true : a === false && b === false ? false : undefined;
  const bool = value => value === undefined ? undefined : value !== 0;
  const packVersion = (a, b, c) => a * 65536 + b * 256 + c;

  function macros(profile) {
    const board32 = profile.board === 'ESP32';
    const board8266 = profile.board === 'ESP8266';
    const boardSTM32 = profile.board === 'STM32F103';
    const [major, minor, patch] = profile.core.split('.').map(Number);
    const definitions = new Map();
    function add(name, enabled, value = 1) {
      definitions.set(name, { defined: enabled, value: enabled ? value : 0 });
    }
    for (const name of ['ESP32', 'ARDUINO_ARCH_ESP32']) add(name, board32);
    for (const name of ['ESP8266', 'ARDUINO_ARCH_ESP8266']) add(name, board8266);
    add('ESP_ARDUINO_VERSION_MAJOR', board32, major);
    add('ESP_ARDUINO_VERSION_MINOR', board32, minor);
    add('ESP_ARDUINO_VERSION_PATCH', board32, patch);
    add('ESP_ARDUINO_VERSION', board32, packVersion(major, minor, patch));
    add('ESP_ARDUINO_VERSION_VAL', board32);
    add('ARDUINO_ESP8266_MAJOR', board8266, major);
    add('ARDUINO_ESP8266_MINOR', board8266, minor);
    add('ARDUINO_ESP8266_REVISION', board8266, patch);
    add('ARDUINO_ESP8266_RELEASE_3_1_2', board8266);
    add('ARDUINO_ARCH_STM32', boardSTM32);
    add('STM32F1xx', boardSTM32);
    add('STM32_CORE_VERSION_MAJOR', boardSTM32, major);
    add('STM32_CORE_VERSION_MINOR', boardSTM32, minor);
    add('STM32_CORE_VERSION_PATCH', boardSTM32, patch);
    add('STM32_CORE_VERSION_EXTRA', boardSTM32, 0);
    add('STM32_CORE_VERSION', boardSTM32, major * 0x1000000 + minor * 0x10000 + patch * 0x100);
    for (const group of STM32F103_GROUPS) {
      if (!boardSTM32 || profile.controllerGroup) add(group, boardSTM32 && profile.controllerGroup === group);
    }
    return definitions;
  }

  // Undefined here also represents a value that could be supplied by an external
  // header or a build flag. It is intentionally not the preprocessor's default 0.
  function evaluate(expression, definitions, expanding = []) {
    const tokens = expression.match(/[A-Za-z_]\w*|0[xX][\da-fA-F']+[uUlL]*|0[bB][01']+[uUlL]*|\d[\d']*[uUlL]*|&&|\|\||==|!=|<=|>=|[^\s]/g) || [];
    if (tokens.length > 256) return undefined;
    const precedence = new Map([['||', 1], ['&&', 2], ['==', 3], ['!=', 3],
      ['<', 4], ['<=', 4], ['>', 4], ['>=', 4]]);
    let index = 0, valid = true;
    const consume = expected => {
      if (tokens[index] === expected) { index++; return true; }
      return false;
    };
    const require = expected => { if (!consume(expected)) valid = false; };
    function operand() {
      const token = tokens[index++];
      if (token === '!') {
        const value = neg(bool(operand()));
        return value === undefined ? undefined : Number(value);
      }
      if (token === '(') {
        const value = read(1);
        require(')');
        return value;
      }
      if (token === 'defined') {
        const parens = consume('(');
        const name = tokens[index++];
        if (!/^[A-Za-z_]\w*$/.test(name || '')) valid = false;
        if (parens) require(')');
        const value = definitions.get(name)?.defined;
        return value === undefined ? undefined : Number(value);
      }
      if (token === 'ESP_ARDUINO_VERSION_VAL' && consume('(')) {
        const args = [read(1)];
        require(','); args.push(read(1));
        require(','); args.push(read(1));
        require(')');
        return definitions.get(token)?.defined && args.every(value => value !== undefined) ? packVersion(...args) : undefined;
      }
      if (/^\d/.test(token || '')) {
        try {
          const value = Number(root.ino2ubiNumberLiterals.parseInteger(token));
          return Number.isSafeInteger(value) ? value : undefined;
        } catch (_) { valid = false; return undefined; }
      }
      if (/^[A-Za-z_]\w*$/.test(token || '')) {
        const macro = definitions.get(token);
        if (macro?.expression && expanding.length < 16 && !expanding.includes(token)) {
          return evaluate(macro.expression, definitions, [...expanding, token]);
        }
        return macro?.value;
      }
      valid = false;
    }
    function read(minimum) {
      let left = operand();
      while ((precedence.get(tokens[index]) || 0) >= minimum) {
        const operator = tokens[index++];
        const right = read(precedence.get(operator) + 1);
        let value;
        if (operator === '&&') value = and(bool(left), bool(right));
        else if (operator === '||') value = or(bool(left), bool(right));
        else if (left !== undefined && right !== undefined) {
          value = { '==': left === right, '!=': left !== right, '<': left < right,
            '<=': left <= right, '>': left > right, '>=': left >= right }[operator];
        }
        left = value === undefined ? undefined : Number(value);
      }
      return left;
    }
    const value = read(1);
    return valid && index === tokens.length ? value : undefined;
  }

  function evaluateBranch(kind, expression, definitions) {
    if (kind.endsWith('def')) {
      const value = definitions.get(expression)?.defined;
      return kind.endsWith('ndef') ? neg(value) : value;
    }
    return bool(evaluate(expression, definitions));
  }

  function arity(source, tokens, opening) {
    let depth = 1;
    for (let i = opening + 1; i < tokens.length; i++) {
      if (tokens[i].text === '(') depth++;
      else if (tokens[i].text === ')' && --depth === 0) return i === opening + 1 ? 0 :
        splitFunctionParameters(source.slice(tokens[opening].pos + 1, tokens[i].pos)).length;
    }
  }

  function signals(source) {
    const directives = cppDirectives(source);
    const clean = maskCppDirectives(maskNonCode(source), directives);
    const tokens = cppTokens(clean);
    const userFunctions = new Set(Object.values(parseFunctions(source)).map(fn => fn.name));
    const localTypes = new Set([...clean.matchAll(/\b(?:class|struct|enum|using)\s+([A-Za-z_]\w*)\s*(?=[{=;])/g)].map(match => match[1]));
    const evidence = [];
    for (const [index, { text, pos }] of tokens.entries()) {
      const before = tokens[index - 1]?.text;
      if (types.has(text) && !localTypes.has(text) && !['.', '->'].includes(before)) {
        evidence.push({ text, pos, profiles: types.get(text) });
      }
      if (tokens[index + 1]?.text !== '(') continue;
      if (before === '.') {
        const receiver = tokens[index - 2]?.text + '.' + text;
        if (receiverCalls.has(receiver)) evidence.push({ text: receiver + '()', pos, profiles: receiverCalls.get(receiver) });
      } else if (!['->', '::'].includes(before) && !userFunctions.has(text)) {
        const signatures = callArity.get(text);
        const count = signatures && arity(source, tokens, index + 1);
        const candidates = signatures?.get(count) ?? calls.get(text);
        if (candidates) evidence.push({ text: text + (count === undefined ? '()' : '() · ' + count + ' арг.'), pos, profiles: candidates, macro: text });
      }
    }
    return { directives, evidence };
  }

  function walkBranches(source, directives, profile, visit, includeMacros, inherited) {
    const stack = [];
    const definitions = macros(profile);
    for (const [name, value] of inherited?.definitions || []) definitions.set(name, value);
    const localDefinitions = new Map(inherited?.locals || []);
    let visibility = true;
    for (const match of source.matchAll(/\bARDUINO_ESP8266_RELEASE_\d+_\d+_\d+\b/g)) {
      if (!definitions.has(match[0])) definitions.set(match[0], { defined: false, value: 0 });
    }
    for (const directive of directives) {
      const { kind, raw } = directive;
      const expression = raw.replace(/^#\s*\w+\s*/, '').replace(/\\\r?\n/g, '').trim();
      visit(directive, visibility, localDefinitions, expression, stack.at(-1)?.guard, definitions);
      if (/^if(?:def|ndef)?$/.test(kind)) {
        const match = evaluateBranch(kind, expression, definitions);
        const guard = '#' + kind + ' ' + expression.slice(0, 100);
        stack.push({ parent: visibility, taken: match, hasElse: false, guard, firstGuard: guard });
        visibility = and(visibility, match);
      } else if (conditional.test(kind)) {
        const branch = stack.at(-1);
        if (!branch || (branch.hasElse && kind !== 'endif')) return false;
        if (kind === 'endif') {
          visibility = branch.parent;
          stack.pop();
        } else {
          branch.hasElse = kind === 'else';
          const match = branch.hasElse ? true : evaluateBranch(kind, expression, definitions);
          branch.guard = branch.hasElse ? '#else после ' + branch.firstGuard : '#' + kind + ' ' + expression.slice(0, 100);
          visibility = and(branch.parent, and(neg(branch.taken), match));
          branch.taken = or(branch.taken, match);
        }
      } else if (visibility === true && kind === 'include' && includeMacros) {
        for (const [name, value] of includeMacros(directive, definitions, localDefinitions)) {
          if (!localDefinitions.has(name)) definitions.set(name, value);
        }
      } else if (visibility !== false && (kind === 'define' || kind === 'undef')) {
        const macro = kind === 'define' ? cppMacroDefinition('#define ' + expression) : null;
        const name = macro?.name ?? (/^[A-Za-z_]\w*$/.test(expression) ? expression : null);
        if (!name) continue;
        const defined = kind === 'define';
        // Only expand atoms here. Evaluating a multi-token replacement
        // separately would change its operator precedence.
        const replacement = defined && !macro?.parameters && /^[A-Za-z_0-9']+$/.test(macro?.value || '') ? macro.value : undefined;
        const value = defined ? undefined : 0;
        const previous = definitions.get(name);
        definitions.set(name, visibility === true ? { defined, value, expression: replacement } : {
          defined: previous?.defined === defined ? defined : undefined,
          value: previous?.value === value ? value : undefined,
          expression: previous?.expression === replacement ? replacement : undefined
        });
        localDefinitions.set(name, visibility === true ? defined : undefined);
      }
    }
    if (stack.length) return false;
    visit(null, visibility, localDefinitions);
    return true;
  }

  function branchRanges(source, profile, { includeMacros, inherited, captureIncludes = false } = {}) {
    const ranges = [], includeStates = new Map();
    let start = 0;
    const valid = walkBranches(source, cppDirectives(source), profile, (directive, active, locals, expression, guard, definitions) => {
      if (captureIncludes && directive?.kind === 'include' && active !== false)
        includeStates.set(directive.position, { definitions: new Map(definitions), locals: new Map(locals) });
      const end = directive?.end ?? source.length;
      if (end > start) ranges.push({ start, end, active });
      start = end;
    }, includeMacros, inherited);
    return { valid, ranges, ...(captureIncludes && { includeStates }) };
  }

  function inspectUnit(source, libraryHeaders, states) {
    const { directives, evidence } = signals(source);
    let uncertain = false;
    for (const state of states) {
      let cursor = 0;
      const pending = [];
      function contribute(signal, active) {
        if (active !== false) pending.push({ ...signal, active });
      }
      const valid = walkBranches(source, directives, state.profile, (directive, visibility, localDefinitions, expression, guard) => {
        while (cursor < evidence.length && evidence[cursor].pos < (directive?.position ?? Infinity)) {
          const item = evidence[cursor++];
          const local = localDefinitions.get(item.macro);
          if (local !== true) contribute(item, local === undefined && localDefinitions.has(item.macro) ? and(visibility, undefined) : visibility);
        }
        if (visibility === false || !directive) return;
        if (directive.kind === 'include') {
          const header = /^(?:<([^>]+)>|"([^"]+)")/.exec(expression);
          const name = header?.[1] ?? header?.[2];
          const candidates = headers.get(name);
          if (candidates && !libraryHeaders.has(name))
            contribute({ text: '<' + name + '>', profiles: candidates }, visibility);
          const providers = libraryHeaders.get(header?.[1]);
          if (providers?.size === 1) {
            const [{ name: library, architectures }] = providers;
            const matching = profiles.filter(profile => architectures.includes(profile.board) || architectures.includes(profile.architecture?.toUpperCase()));
            if (architectures.length && !architectures.includes('*') && matching.length !== profiles.length)
              contribute({ text: 'архитектура библиотеки ' + library + ' (' + architectures.join(', ') + ')',
                profiles: matching }, visibility);
          }
        } else if (directive.kind === 'error') {
          contribute({ text: '#error (строка ' + (source.slice(0, directive.position).split('\n').length) + ')' +
            (guard ? ' при ' + guard : ''), profiles: [] }, visibility);
        }
      });
      if (!valid) { uncertain = true; continue; }
      for (const sign of pending) record(state, sign, sign.active);
    }
    return uncertain;
  }

  function record(state, sign, active) {
    if (sign.profiles.includes(state.profile)) state.match.add(sign.text);
    else (active === true ? state.reject : state.maybe).add(sign.text);
  }

  const profileFields = /^(?:targetProfile|arduinoProfile|platform|targetPlatform|architecture|board|targetBoard|fqbn|controller|coreVersion|arduinoCoreVersion)$/i;
  const isProfileField = name => profileFields.test(name || '');

  function profileMetadata(result, keys) {
    const signs = [];
    const nodes = result.graph?.nodes || [];
    for (const key of keys) {
      const fields = (nodes[key]?.children || []).map(index => nodes[index]).filter(node => isProfileField(node.name));
      const data = fields.map(node => ({ field: node.name, value: (node.ref === undefined ? node : nodes[node.target])?.text?.trim() || '' }));
      for (const { field, value } of data) {
        if (/version$/i.test(field)) continue;
        const stm = /^(STM32F103)(x[6BEG])?(?:-arduino-([0-9]+\.[0-9]+\.[0-9]+)|\s+(?:Arduino\s+)?Core\s+([0-9]+\.[0-9]+\.[0-9]+))?$/i.exec(value);
        if (stm) {
          const versions = [stm[3] || stm[4], ...data.filter(item => /version$/i.test(item.field)).map(item => item.value)]
            .filter(version => /^\d+\.\d+\.\d+$/.test(version || ''));
          const group = stm[2] && 'STM32F103x' + stm[2].slice(1).toUpperCase();
          signs.push({ text: 'метаданные ' + field + '=' + value, profiles: stm32.filter(profile => versions.every(version => profile.core === version)),
            exactCore: versions.length > 0, group });
          continue;
        }
        const match = /^(?:ARDUINO_ARCH_|ESPRESSIF)?(ESP8266|ESP32|8266|32)(?:-arduino-([0-9]+\.[0-9]+\.[0-9]+)|\s+(?:Arduino\s+)?Core\s+([0-9]+\.[0-9]+\.[0-9]+)|:[^:\s]+:[^\s]+)?$/i.exec(value);
        if (!match) continue;
        const architecture = match[1].toUpperCase();
        // Bare numbers in arbitrary board metadata are not architecture identifiers.
        if (!architecture.startsWith('ESP') && !/^espressif/i.test(value)) continue;
        const candidates = family(architecture.startsWith('ESP') ? architecture : 'ESP' + architecture);
        const versions = [match[2] || match[3], ...data.filter(item => /version$/i.test(item.field)).map(item => item.value)]
          .filter(version => /^\d+\.\d+\.\d+$/.test(version || ''));
        signs.push({ text: 'метаданные ' + field + '=' + value + (versions.length ? ' · Core ' + [...new Set(versions)].join(', ') : ''),
          profiles: candidates.filter(profile => versions.every(version => profile.core === version)) });
      }
    }
    return signs;
  }

  function unitForBlock(block, controllerConditions) {
    const { code } = block;
    const legacy = block.format === 'legacy';
    const source = legacy ? [...code.declarations, ...code.functions, code.setup, code.loop]
      .map(part => part?.text ?? '').join('\n') : code.fragments.filter(fragment =>
      !controllerConditions.has(fragment.condition?.key) || (fragment.conditionType ?? 'none') === 'none').map(fragment => fragment.tokens
      .map(token => token.isComment || token.isTextConstant ? (token.text ?? '').replace(/[^\r\n]/g, ' ') :
        token.kind === 'text' ? token.text ?? '' : 'ubi_tag').join('')).join('\n');
    return { source, libraryHeaders: root.ino2ubiLibraryAudit.embeddedHeaders(block.libraries) };
  }

  function decide(units, metadata = []) {
    const states = profiles.map(profile => ({ profile, match: new Set(), reject: new Set(), maybe: new Set() }));
    for (const sign of metadata) for (const state of states) record(state, sign, true);
    let malformed = false;
    for (const unit of units) malformed = inspectUnit(unit.source, unit.libraryHeaders, states) || malformed;
    // The new family must have positive evidence; a branch excluding ESP alone
    // is not evidence of STM32F103.
    const plausible = states.filter(state => !state.reject.size && (state.profile.board !== 'STM32F103' || state.match.size));
    const boards = new Set(plausible.map(state => state.profile.board));
    const excluded = [...new Set(states.flatMap(state => [...state.reject]))];
    const conditionalEvidence = [...new Set(plausible.flatMap(state => [...state.maybe]))];
    const reasons = [...new Set([...plausible.flatMap(state => [...state.match]), ...excluded, ...conditionalEvidence])].slice(0, 6);
    if (malformed) return { kind: 'uncertain', reasons, detail: 'Не удалось разобрать условные директивы.' };
    if (plausible.length === 1 && !conditionalEvidence.length) {
      return { kind: 'profile', profile: plausible[0].profile, board: plausible[0].profile.board, reasons };
    }
    if (!plausible.length) return { kind: 'conflict', reasons, detail: 'Признаки противоречат друг другу или требуют неподдерживаемый профиль.' };
    if (conditionalEvidence.length) return { kind: 'uncertain', reasons, detail: 'Совместимость зависит от неизвестных условий компиляции.' };
    if (boards.size === 1) return { kind: 'family', board: plausible[0].profile.board, reasons, detail: 'Версия Core не установлена.' };
    const detail = reasons.length ? 'Условные ветви допускают несколько платформ.' : 'Однозначных признаков платформы нет.';
    return { kind: 'neutral', reasons, detail };
  }

  function fromSource(source) {
    return decide([{ source, libraryHeaders: new Map() }]);
  }

  function fromUbi(result, option) {
    const chosen = new Set(option.keys);
    const blocks = result.blocks.filter(block => chosen.has(block.key));
    const keys = new Set(chosen);
    const shared = new Set();
    function collect(node) {
      if (!node) return false;
      const selected = (node.items || []).map(collect).some(Boolean) || chosen.has(node.block);
      if (selected) {
        keys.add(node.key);
        if (node.descriptor) keys.add(node.descriptor.key);
        if (node.shared) shared.add(node.shared);
      }
      return selected;
    }
    collect(result.tree);
    if (option.shared) shared.add(option.shared);
    for (const context of shared) {
      keys.add(context.key);
      const node = result.graph.nodes[context.key];
      const field = node?.children.map(key => result.graph.nodes[key]).find(item => item.name === 'mainParametrs');
      if (field) keys.add(field.ref === undefined ? field.key : field.target);
      blocks.push(context);
    }
    const usesController = parts => parts.some(part => part.operand?.kind === 'controller' || usesController(part.parts || []));
    const controllerConditions = new Set(blocks.flatMap(block => (block.conditions || [])
      .filter(condition => usesController(condition.parts || [])).map(condition => condition.key)));
    const nodes = result.graph.nodes;
    const field = (node, name) => {
      const slot = node?.children.map(key => nodes[key]).find(child => child.name === name);
      return slot?.ref === undefined ? slot : nodes[slot.target];
    };
    const containsController = (node, visited = new Set()) => {
      if (!node || visited.has(node.key)) return false;
      visited.add(node.key);
      if (field(node, 'operand')?.type === 'UserCodeMultiBlockCPUParametr class') return true;
      return (field(node, 'conditionParts')?.children || []).some(key => containsController(
        nodes[key].ref === undefined ? nodes[key] : nodes[nodes[key].target], visited));
    };
    for (const block of blocks) for (const fragment of block.code.fragments || []) {
      const key = fragment.condition?.key;
      if (key !== undefined && (containsController(nodes[key]) ||
          (chosen.size > 1 && result.tree.type === 'BlocksLibraryGroup'))) controllerConditions.add(key);
    }
    const metadata = profileMetadata(result, keys);
    const units = blocks.map(block => unitForBlock(block, controllerConditions));
    // The original legacy PWM blocks describe STM32F103 explicitly and use
    // the F1 GPIO/RCC/timer register layout. env="Arduino" alone is generic.
    for (const [index, block] of blocks.entries()) {
      const selected = /^INO2UBI target: STM32F103 Core 3\.0\.0 \/ (STM32F103x[6BEG])\s*$/m.exec(block.description?.text || '');
      if (selected) metadata.push({ text: selected[0].trim(), profiles: stm32, group: selected[1], exactCore: true });
      const source = units[index].source;
      const code = maskNonCode(source);
      if (block.format === 'legacy' && /\bSTM32F103\b/i.test(block.description?.text || '') &&
          !cppDirectives(source).some(directive => conditional.test(directive.kind)) &&
          /\bRCC\s*->\s*APB[12]ENR\b/.test(code) && /\bGPIO[AB]\s*->\s*CR[LH]\b/.test(code) &&
          /\bTIM[1-4]\s*->\s*(?:PSC|ARR)\b/.test(code))
        metadata.push({ text: 'STM32F103: описание и нативные регистры GPIO/RCC/TIM', profiles: stm32 });
    }
    const detected = decide(units, metadata);
    if (detected.board === 'STM32F103') {
      const signs = metadata.filter(sign => sign.profiles.some(profile => profile.board === detected.board));
      const groups = [...new Set(signs.map(sign => sign.group).filter(Boolean))];
      const group = groups.length === 1 ? { controllerGroup: groups[0] } : {};
      if (!signs.some(sign => sign.exactCore))
        return { kind: 'family', board: detected.board, reasons: detected.reasons, ...group,
          detail: 'Распознано семейство STM32F103. Версия Core не установлена.' +
            (groups.length === 1 ? '' : ' Группа контроллера не установлена.') };
      return { ...detected, ...group };
    }
    // Core-3-only API identifies the major version, not the exact release of an imported block.
    if (esp32v3.includes(detected.profile) && !metadata.some(sign => sign.profiles.length === 1 && sign.profiles[0] === detected.profile))
      return { kind: 'family', board: detected.board, reasons: detected.reasons,
        detail: 'Обнаружены признаки Core 3.x. Точная версия Core не установлена.' };
    return detected;
  }

  root.ino2ubiPlatformDetection = Object.freeze({ fromSource, fromUbi, branchRanges, isProfileField });
})(window);
