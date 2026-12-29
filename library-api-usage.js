/* Informational API evidence from the existing C++ syntax tree and library catalog. */
(function (root) {
  'use strict';

  const words = text => text.split(' ');
  const signature = (methods, callbacks = {}, objects = {}) => ({
    methods: Object.fromEntries(Object.entries(methods).map(([type, names]) => [type, names ? words(names) : []])),
    callbacks, objects
  });
  const tcp = signature({
    AsyncClient: 'add abort ack ackLater ackPacket canSend close connect connected localIP localPort onAck onConnect onData onDisconnect onError onPacket onPoll onTimeout remoteIP remotePort send setAckTimeout setNoDelay setRxTimeout space state write',
    AsyncServer: 'begin end onClient setNoDelay status'
  }, { onAck: 0, onClient: 0, onConnect: 0, onData: 0, onDisconnect: 0, onError: 0, onPacket: 0, onPoll: 0, onTimeout: 0 });
  const catalog = {
    'AsyncMqttClient.h': signature({
      AsyncMqttClient: 'connect connected disconnect onConnect onDisconnect onMessage onPublish onSubscribe onUnsubscribe publish setCleanSession setClientId setCredentials setKeepAlive setMaxTopicLength setSecure setServer setWill subscribe unsubscribe',
      AsyncMqttClientMessageProperties: '', AsyncMqttClientDisconnectReason: ''
    }, { onConnect: 0, onDisconnect: 0, onMessage: 0, onPublish: 0, onSubscribe: 0, onUnsubscribe: 0 }),
    'PubSubClient.h': signature({
      PubSubClient: 'connect connected disconnect getBufferSize loop publish setBufferSize setCallback setClient setKeepAlive setServer setSocketTimeout state subscribe unsubscribe beginPublish endPublish write'
    }, { setCallback: 0 }),
    'AsyncTCP.h': tcp,
    'ESPAsyncTCP.h': tcp,
    'ESPAsyncWebServer.h': signature({
      AsyncWebServer: 'addHandler begin end on onFileUpload onNotFound onRequestBody onSslFileRequest serveStatic',
      AsyncWebServerRequest: 'authenticate beginResponse client getParam hasParam method onDisconnect redirect requestAuthentication send url',
      AsyncWebServerResponse: 'addHeader', AsyncWebHandler: '',
      AsyncWebSocket: 'cleanupClients client close closeAll count onEvent text textAll',
      AsyncWebSocketClient: 'close text', AsyncEventSource: 'close count onConnect send',
      AsyncEventSourceClient: 'close send'
    }, { on: 2, onConnect: 0, onDisconnect: 0, onEvent: 0, onFileUpload: 0, onNotFound: 0, onRequestBody: 0, onSslFileRequest: 0 }),
    'NTPClient.h': signature({
      NTPClient: 'begin end forceUpdate getDay getEpochTime getFormattedTime getHours getMinutes getSeconds isTimeSet setPoolServerName setTimeOffset setUpdateInterval update'
    }),
    'Ethernet.h': signature({
      EthernetClass: 'begin dnsServerIP gatewayIP hardwareStatus init linkStatus localIP maintain setDnsServerIP setGatewayIP setLocalIP setSubnetMask subnetMask',
      EthernetClient: 'available connect connected read remoteIP remotePort stop write',
      EthernetServer: 'accept available begin write',
      EthernetUDP: 'available begin beginPacket endPacket parsePacket read remoteIP remotePort stop write'
    }, {}, { Ethernet: 'EthernetClass' }),
    'Preferences.h': signature({
      Preferences: 'begin clear end freeEntries getBool getBytes getBytesLength getChar getDouble getFloat getInt getLong getLong64 getShort getString getType getUChar getUInt getULong getULong64 getUShort isKey putBool putBytes putChar putDouble putFloat putInt putLong putLong64 putShort putString putUChar putUInt putULong putULong64 putUShort remove'
    }),
    'math.h': { functions: words('abs fabs acos acosh asin asinh atan atan2 atanh cbrt ceil copysign cos cosh erf erfc exp exp2 expm1 floor fma fmax fmin fmod frexp hypot ilogb isfinite isinf isnan isnormal ldexp lgamma log log10 log1p log2 logb lrint lround modf nan nearbyint nextafter pow remainder rint round scalbn signbit sin sinh sqrt tan tanh tgamma trunc')
      .flatMap(name => ['abs', 'isfinite', 'isinf', 'isnan', 'isnormal', 'signbit'].includes(name) ? [name] : [name, name + 'f', name + 'l']) },
    'Arduino.h': { functions: words('pinMode digitalRead digitalWrite digitalPinToInterrupt attachInterrupt attachInterruptArg detachInterrupt pulseIn pulseInLong analogRead analogReadMilliVolts analogReadResolution analogReference analogSetAttenuation analogSetPinAttenuation analogWrite analogWriteFrequency analogWriteResolution analogWriteFreq analogWriteRange tone noTone millis micros delay delayMicroseconds ledcAttachPin ledcDetachPin ledcRead ledcSetup ledcWrite ledcWriteTone timerBegin timerEnd timerStart timerStop timerRestart timerRead timerReadMicros timerReadMillis timerReadSeconds timerWrite timerAttachInterrupt timerDetachInterrupt timerAlarmWrite timerAlarmEnable timerAlarmDisable timer0_attachInterrupt timer0_detachInterrupt timer0_write timer0_read timer1_attachInterrupt timer1_detachInterrupt timer1_enable timer1_disable timer1_write timer1_read'),
      callbacks: { attachInterrupt: 1, attachInterruptArg: 1, timerAttachInterrupt: 1,
        timer0_attachInterrupt: 0, timer1_attachInterrupt: 0 } }
  };
  const scopeTypes = new Set(words('compound_statement namespace_definition class_specifier struct_specifier function_definition lambda_expression for_statement for_range_loop if_statement switch_statement while_statement catch_clause'));
  const declarationTypes = new Set(words('declaration field_declaration for_range_loop'));
  const typeDeclarations = new Set(words('class_specifier struct_specifier union_specifier enum_specifier alias_declaration'));
  const namePattern = /^[A-Za-z_]\w*$/;
  const typePattern = /^(?:::)?([A-Za-z_]\w*)$/;
  const field = (node, name) => node?.childForFieldName(name);

  function declaratorNames(node) {
    if (!node) return [];
    if (['identifier', 'field_identifier', 'type_identifier'].includes(node.type)) return [node];
    if (node.type === 'structured_binding_declarator') return node.namedChildren;
    if (node.type === 'qualified_identifier') return declaratorNames(field(node, 'name'));
    if (node.type === 'reference_declarator' || node.type === 'parenthesized_declarator')
      return declaratorNames(node.namedChildren.at(-1));
    return declaratorNames(field(node, 'declarator'));
  }

  function scopedName(node) {
    if (node?.type === 'identifier') return { name: node.text, leaf: node };
    if (node?.type !== 'qualified_identifier') return {};
    const scope = field(node, 'scope'), leaf = field(node, 'name');
    if (leaf?.type === 'identifier' && (!scope || namePattern.test(scope.text)))
      return { qualifier: scope?.text || '', absolute: !scope, name: leaf.text, leaf };
    if (!scope && leaf?.type === 'qualified_identifier') {
      const nested = scopedName(leaf);
      if (nested.qualifier) return { ...nested, absolute: true };
    }
    return {};
  }

  function callbackName(call, index) {
    if (index === undefined) return '';
    const args = field(call, 'arguments')?.namedChildren || [];
    const node = args[index] || (index === 2 && args.length === 2 ? args[1] : undefined);
    if (node?.type === 'lambda_expression') return 'лямбда';
    const value = node?.type === 'pointer_expression' ? field(node, 'argument') : node;
    return /^(?:::)?[A-Za-z_]\w*(?:::[A-Za-z_]\w*)*$/.test(value?.text || '') ? value.text : '';
  }

  function inspect(source, sourceHeaders, { implicitArduino = true, board, uncertainHeaders = [],
    allOccurrences = false, apiCatalog = catalog, includeResultType = false, reportUnavailable = false } = {}) {
    const headers = new Set(sourceHeaders);
    if (implicitArduino) headers.add('Arduino.h');
    const enabled = Object.entries(apiCatalog).filter(([header]) => headers.has(header));
    if (!enabled.length) return [];
    const macros = new Set(cppDirectives(source).filter(d => d.kind === 'define')
      .map(d => /^#\s*define\s+(\w+)/.exec(d.raw)?.[1]));
    return root.ino2ubiSyntax.withTree(source, tree => collect(tree, enabled, macros, board,
      new Set(uncertainHeaders), allOccurrences, includeResultType),
      { allowErrors: enabled.some(([, entry]) => entry.nativeSymbol || entry.registerObjects) }) ?? (reportUnavailable ? null : []);
  }

  function collect(tree, enabled, macros, board, uncertainHeaders, allOccurrences, includeResultType) {
    const nativeEntries = enabled.filter(([, item]) => item.nativeSymbol || item.registerObjects);
    const top = { names: new Map() };
    const nodes = [];
    const userTypes = new Set();
    const aliases = new Set();
    const classMembers = new Map();
    const results = new Map();
    const classes = new Map();
    for (const [header, entry] of enabled) {
      for (const name of Object.keys(entry.methods || {})) {
        if (!classes.has(name)) classes.set(name, []);
        classes.get(name).push([header, entry]);
      }
    }

    function bind(scope, node, name, type, forward = false, rawType = '', functionBinding = false) {
      if (!scope.names.has(name)) scope.names.set(name, []);
      scope.names.get(name).push({ type, rawType, functionBinding, position: forward ? -1 : node.startIndex });
    }
    function declaredType(node) {
      const type = field(node, 'type');
      return type?.type === 'placeholder_type_specifier' ? null : (typePattern.exec(type?.text || '')?.[1] || '');
    }
    function declarations(node, scope) {
      const type = declaredType(node);
      for (const declarator of node.childrenForFieldName('declarator')) {
        for (const name of declaratorNames(declarator))
          bind(scope, name, name.text, type, node.type === 'field_declaration' || declarator.type === 'function_declarator', field(node, 'type')?.text);
      }
    }
    function walk(node, parent) {
      const scope = scopeTypes.has(node.type) ? { names: new Map(), parent } : parent;
      nodes.push([node, scope]);
      if (typeDeclarations.has(node.type)) {
        const name = field(node, 'name');
        if (name) (node.type === 'alias_declaration' ? aliases : userTypes).add(name.text);
        if (name && (node.type === 'class_specifier' || node.type === 'struct_specifier')) {
          if (!classMembers.has(name.text)) classMembers.set(name.text, []);
          classMembers.get(name.text).push(scope.names);
        }
      } else if (node.type === 'type_definition') {
        for (const name of declaratorNames(field(node, 'declarator'))) aliases.add(name.text);
      } else if (node.type === 'using_declaration') {
        const value = node.namedChildren[0];
        const { name, qualifier } = scopedName(value);
        if (name && qualifier !== 'std') {
          bind(scope, value, name, '', true);
          if (classes.has(name)) aliases.add(name);
        }
        if (node.children.some(child => child.type === 'namespace') && value?.text !== 'std') scope.usingNamespace = true;
      }
      if (declarationTypes.has(node.type)) declarations(node, scope);
      if (node.type === 'function_definition') {
        const declarator = field(node, 'declarator'), target = field(declarator, 'declarator');
        if (target?.type === 'qualified_identifier') scope.memberOwner = field(target, 'scope')?.text;
        else {
          for (const name of declaratorNames(declarator)) bind(parent, name, name.text, '', true, '', parent === top);
        }
      }
      if (node.type === 'function_definition' || node.type === 'lambda_expression') {
        const parameters = field(field(node, 'declarator'), 'parameters');
        for (const parameter of parameters?.namedChildren || []) declarations(parameter, scope);
        for (const capture of field(node, 'captures')?.namedChildren || []) {
          const name = field(capture, 'left');
          if (name?.type === 'identifier') bind(scope, name, name.text, null);
        }
      }
      node.namedChildren.forEach(child => walk(child, scope));
    }
    function binding(scope, node) {
      for (; scope; scope = scope.parent) {
        const visible = scope.names.get(node.text)?.findLast(item => item.position <= node.startIndex);
        if (visible) return visible;
        if (classMembers.get(scope.memberOwner)?.some(names => names.has(node.text))) return { type: '' };
      }
    }
    function resolvedClass(name) {
      return !userTypes.has(name) && !aliases.has(name) && !macros.has(name) ? classes.get(name) || [] : [];
    }
    function record(leaf, entries, kind, subject, confirmed, callback = '', owner, call, scope, objectValue = false, details) {
      if (!entries.length || macros.has(leaf.text)) return;
      const names = entries.map(([header]) => header);
      const certain = confirmed && names.length === 1 && !uncertainHeaders.has(names[0]);
      const argumentList = field(call, 'arguments');
      const args = argumentList?.namedChildren;
      // Record only the shape and small literal switches used by the API rules.
      const arity = args?.length;
      const numericHttpStatus = owner === 'AsyncWebServerRequest' && leaf.text === 'send' &&
        args?.[0]?.type === 'number_literal' && /^[1-5]\d\d$/.test(args[0].text);
      const hasQos = leaf.text === 'subscribe' && (owner === 'AsyncMqttClient' || owner === 'PubSubClient') ||
        owner === 'AsyncMqttClient' && leaf.text === 'publish';
      const qosText = hasQos && args?.[1]?.type === 'number_literal' ? args[1].text : '';
      const qos = /^[012][uUlL]*$/.test(qosText) ? Number(qosText[0]) : undefined;
      const key = JSON.stringify([names, kind, subject, certain, callback, owner, arity, qos, numericHttpStatus,
        allOccurrences ? leaf.startIndex : null]);
      const initializer = includeResultType && call?.parent?.type === 'init_declarator' &&
        field(call.parent, 'value')?.id === call.id ? call.parent : null;
      const resultType = initializer ? field(initializer.parent, 'type')?.text : undefined;
      const resultDeclarator = initializer ? field(initializer, 'declarator')?.text : undefined;
      if (!results.has(key)) results.set(key, { headers: names, kind, subject, confirmed: certain, callback,
        ...(resultType && { resultType, resultDeclarator }),
        ...(includeResultType && objectValue && { objectValue: true }),
        ...details,
        ...(includeResultType && args && scope && { argumentTypes: args.map(arg => arg.type === 'identifier' ? binding(scope, arg)?.rawType || '' : '') }),
        symbol: leaf.text, owner, arity, qos, numericHttpStatus, offset: leaf.startIndex, endOffset: leaf.endIndex,
        ...(allOccurrences && args && {
          argumentSpan: { start: argumentList.startIndex + 1, end: argumentList.endIndex - 1 },
          arguments: args.map(arg => ({ start: arg.startIndex, end: arg.endIndex, kind: arg.type }))
        }) });
    }
    const hasMethod = (entry, name, type) => type ? entry.methods?.[type]?.includes(name) :
      Object.values(entry.methods || {}).some(methods => methods.includes(name));

    function method(node, scope, call) {
      let leaf, entries, subject, receiverType, bound = true;
      if (node.type === 'field_expression') {
        const receiver = field(node, 'argument');
        leaf = field(node, 'field');
        if (leaf?.type !== 'field_identifier' || !receiver) return;
        const name = scopedName(receiver);
        if (name.qualifier) return;
        const symbol = name.leaf && binding(name.absolute ? top : scope, name.leaf);
        const object = !symbol && name.name && !macros.has(name.name) &&
          enabled.find(([, entry]) => Object.hasOwn(entry.objects || {}, name.name));
        receiverType = object ? object[1].objects[name.name] : symbol?.type;
        entries = receiverType ? resolvedClass(receiverType) : [];
        if (!entries.length && symbol?.type != null && symbol.rawType && !aliases.has(symbol.type)) return;
        bound = entries.length > 0 && !macros.has(receiver.text);
        const operator = field(node, 'operator')?.text;
        subject = (name.name ? receiver.text : 'выражение') + operator + leaf.text;
      } else {
        const { name, qualifier, absolute, leaf: member } = scopedName(node);
        if (!qualifier || !(entries = resolvedClass(qualifier)).length) return;
        receiverType = qualifier;
        leaf = member;
        subject = (absolute ? '::' : '') + qualifier + '::' + name;
      }
      const matching = (entries.length ? entries : enabled)
        .filter(([, entry]) => hasMethod(entry, leaf.text, entries.length ? receiverType : undefined));
      if (!matching.length && !entries.length) return;
      const known = matching.length > 0 && bound;
      const candidates = matching.length ? matching : entries;
      const callback = known && candidates.length === 1 && call ?
        callbackName(call, candidates[0][1].callbacks[leaf.text]) : '';
      const argument = field(call, 'arguments')?.namedChildren[candidates[0]?.[1].callbacks?.[leaf.text]];
      const callbackValue = argument?.type === 'pointer_expression' ? field(argument, 'argument') : argument;
      const callbackBound = callbackValue?.type === 'identifier' && !macros.has(callbackValue.text) &&
        binding(scope, callbackValue)?.functionBinding;
      record(leaf, candidates, 'method', subject, known, callback, receiverType, call, scope, false,
        { callbackBound: Boolean(callbackBound) });
    }

    function nativeRegister(node, scope) {
      const receiver = field(node, 'argument'), member = field(node, 'field');
      if (node.hasError || receiver?.type !== 'identifier' || member?.type !== 'field_identifier' ||
          field(node, 'operator')?.text !== '->' || binding(scope, receiver) || macros.has(receiver.text)) return;
      const entry = nativeEntries.find(([, item]) => Object.hasOwn(item.registerObjects || {}, receiver.text));
      if (!entry) return;
      const parent = node.parent;
      const right = parent?.type === 'assignment_expression' && field(parent, 'left')?.id === node.id ? field(parent, 'right') : null;
      const assignment = right ? { operator: sourceTextBetween(node, right, parent), start: right.startIndex, end: right.endIndex } : undefined;
      record(member, [entry], 'register', receiver.text + '->' + member.text, true, '', entry[1].registerObjects[receiver.text],
        undefined, scope, false, { receiver: receiver.text, receiverOffset: receiver.startIndex, assignment });
    }
    function sourceTextBetween(left, right, parent) {
      return parent.text.slice(left.endIndex - parent.startIndex, right.startIndex - parent.startIndex).trim();
    }
    function hardwareConstructor(node, declarator, type, entries, scope) {
      if (!entries.some(([, item]) => item.nativeConstructors?.includes(type))) return;
      let target, name, arg;
      if (declarator.type === 'function_declarator') {
        const params = field(declarator, 'parameters')?.namedChildren || [];
        const param = params.length === 1 && params[0];
        arg = param && field(param, 'type');
        if (!arg || field(param, 'declarator')) return;
        name = declaratorNames(declarator)[0];
      } else if (declarator.type === 'init_declarator') {
        const value = field(declarator, 'value');
        const args = value?.type === 'new_expression' ? field(value, 'arguments') : value;
        if (!['argument_list', 'initializer_list'].includes(args?.type) || args.namedChildren.length !== 1) return;
        arg = args.namedChildren[0];
        name = declaratorNames(declarator)[0];
      }
      if (!name || !arg || !/^(?:TIM\d+|TIMER_TONE|TIMER_SERVO)$/.test(arg.text) ||
          binding(scope, arg) || macros.has(arg.text) || userTypes.has(arg.text)) return;
      target = arg.text;
      record(name, entries, 'hardware-constructor', name.text, true, '', type, undefined, scope, false,
        { timer: target, timerOffset: arg.startIndex });
    }
    walk(tree, top);
    for (const [node, scope] of nodes) {
      if (nativeEntries.length && node.type === 'field_expression') nativeRegister(node, scope);
      if (nativeEntries.length && ['identifier', 'type_identifier'].includes(node.type) && !binding(scope, node) &&
          !userTypes.has(node.text) && !aliases.has(node.text) && !macros.has(node.text)) {
        const entry = nativeEntries.find(([, item]) => item.nativeSymbol?.(node.text));
        if (entry) record(node, [entry], 'native-symbol', node.text, true);
      }
      if (node.type === 'type_identifier') {
        const qualified = node.parent?.type === 'qualified_identifier' ? node.parent.text : node.text;
        if (typePattern.test(qualified)) record(node, resolvedClass(node.text), 'class', node.text, true, '', node.text);
      } else if (node.type === 'declaration' || node.type === 'parameter_declaration' || node.type === 'field_declaration') {
        const type = declaredType(node), entries = resolvedClass(type);
        if (entries.length) for (const declarator of node.childrenForFieldName('declarator')) {
          hardwareConstructor(node, declarator, type, entries, scope);
          if (declarator.type === 'function_declarator') continue;
          const shape = declarator.type === 'init_declarator' ? field(declarator, 'declarator') : declarator;
          const objectValue = node.type !== 'parameter_declaration' &&
            !node.children.some(child => child.type === 'storage_class_specifier' && child.text === 'extern') &&
            ['identifier', 'field_identifier'].includes(shape?.type);
          for (const name of declaratorNames(declarator))
            record(name, entries, 'object', name.text + ' (' + type + ')', true, '', type, undefined, undefined, objectValue);
        }
      } else if (node.type === 'call_expression') {
        const callee = field(node, 'function');
        const { name, qualifier, absolute, leaf } = scopedName(callee);
        if (callee?.type === 'field_expression' || qualifier) method(callee, scope, node);
        if (!name || (qualifier !== undefined && qualifier !== '' && qualifier !== 'std')) continue;
        if (qualifier !== 'std' && binding(absolute ? top : scope, leaf)) continue;
        const entries = enabled.filter(([header, entry]) => entry.functions?.includes(name) &&
          (qualifier !== 'std' || header === 'math.h') && (header !== 'Arduino.h' ||
            (board !== 'ESP8266' || !/^(?:ledc|timer[A-Z]|analogSet|analogReadMilliVolts|analogReadResolution|analogWriteFrequency$)/.test(name)) &&
            (board !== 'ESP32' || !/^(?:timer[01]_|analogWriteFreq$|analogWriteRange$|analogReference$)/.test(name))));
        let ambiguous = false;
        if (qualifier === undefined)
          for (let current = scope; current; current = current.parent) ambiguous ||= Boolean(current.usingNamespace);
        record(leaf, entries, 'function', qualifier === undefined ? name : qualifier + '::' + name,
          !ambiguous && name !== 'abs',
          entries.length === 1 ? callbackName(node, entries[0][1].callbacks?.[name]) : '', undefined, node, scope);
      } else if (node.type === 'qualified_identifier' && node.parent?.type === 'pointer_expression') {
        method(node, scope);
      } else if (node.type === 'identifier' && node.parent?.type === 'field_expression' &&
          field(node.parent, 'argument')?.id === node.id && !binding(scope, node)) {
        const object = enabled.find(([, entry]) => Object.hasOwn(entry.objects || {}, node.text));
        if (object) record(node, [object], 'object', node.text, true, '', object[1].objects[node.text]);
      }
    }
    return [...results.values()];
  }

  root.ino2ubiLibraryApiUsage = Object.freeze({ inspect });
})(window);
