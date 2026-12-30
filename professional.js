/* Experimental FLProg Code Professional (UserCodeMultiBlock) generator.
 * Uses a trimmed, structurally authentic SHT3x template, not the Code Basic XML format.
 * All processing runs locally in the browser. */
(function (root) {
  'use strict';
  function atSetting(error, code, target, advice) {
    error.diagnosticTarget = { code, setting: true, ...target, advice };
    return error;
  }
  const XML_TYPE = 'sixx.object';
  const nameAttr = 'sixx.name', idAttr = 'sixx.id', refAttr = 'sixx.idref';
  const TYPE = {
    'bool':'BooleanDataType', 'boolean':'BooleanDataType',
    'byte':'ByteDataType', 'uint8_t':'ByteDataType',
    'char':'CharDataType', 'int':'IntegerDataType', 'int16_t':'IntegerDataType',
    'uint16_t':'IntegerDataType', 'long':'LongDataType','int32_t':'LongDataType',
    'unsigned long':'UnsignedLongDataType', 'uint32_t':'UnsignedLongDataType',
    'float':'FloatDataType', 'double':'FloatDataType', 'String':'StringDataType'
  };
  const RECOGNIZED = new Set(Object.keys(TYPE));
  const CONDITION_OPERATORS = new Map([
    ['==','UserCodeMultiBlockSubConditionEqualOperator class'],
    ['!=','UserCodeMultiBlockSubConditionNotEqualOperator class'],
    ['>','UserCodeMultiBlockSubConditionMoreOperator class'],
    ['>=','UserCodeMultiBlockSubConditionMoreOrEqualOperator class'],
    ['<=','UserCodeMultiBlockSubConditionLessOrEqualOperator class']
  ]);
  const CONDITION_LINKS = Object.freeze(['and','or']);
  const CODE_PART_SECTIONS = Object.freeze(['declare','setup','loop','function']);
  function conditionOperandOptions(type) {
    const operandType=TYPE[type];
    if (['IntegerDataType','ByteDataType','LongDataType','UnsignedLongDataType'].includes(operandType)) {
      const operators=operandType==='UnsignedLongDataType'?['==','!=']:[...CONDITION_OPERATORS.keys()];
      return {kind:'number',operators};
    }
    const kind={BooleanDataType:'boolean',StringDataType:'string',CharDataType:'char'}[operandType];
    return kind?{kind,operators:kind==='string'?['==','!=']:['==']}:null;
  }
  function codePartPositions(scope,section) {
    if (!CODE_PART_SECTIONS.includes(section)) return [];
    if (section==='function') return ['neitral'];
    return section==='loop' && scope==='instance'?['start','insert','stop']:['start','stop'];
  }
  const PARAMETER_SPECIES = new Map([
    ['input','UserCodeMultiBlockInputFieldParametrSpecies'],
    ['select','UserCodeMultiBlockComboBoxParametrSpecies'],
    ['radio','UserCodeMultiBlockRadioButtonParametrSpecies'],
    ['checkbox','UserCodeMultiBlockCheckBoxParametrSpecies']
  ]);
  const BOOLEAN_CHOICES = Object.freeze([
    Object.freeze({value:'true',label:'True'}), Object.freeze({value:'false',label:'False'})
  ]);
  function parameterEditorOptions(info) {
    const type=TYPE[info.type];
    const boolean=type==='BooleanDataType';
    const forms={};
    if (RECOGNIZED.has(info.type)) {
      if (boolean) forms.checkbox={};
      else forms.input={limits:!['StringDataType','CharDataType'].includes(type)};
      if (['BooleanDataType','ByteDataType','IntegerDataType','StringDataType'].includes(type)) forms.select={choices:true};
      forms.radio={choices:true};
    }
    return {forms, boolean, booleanChoices:boolean?BOOLEAN_CHOICES:[],
      species:info.species ?? (boolean || info.choices!=null?'radio':'input')};
  }
  function validConditionBinding(mode, condition) {
    return mode==='none' ? condition===undefined :
      ['true','false'].includes(mode) && typeof condition==='string' && Boolean(condition.trim());
  }
  function expandVisibilityGroups(options) {
    const groups=options.state?.visibilityGroups;
    if (groups===undefined || (Array.isArray(groups) && !groups.length)) return options;
    if (!Array.isArray(groups)) throw new Error('Повреждены настройки групп видимости.');
    const variables={...options.state.variables};
    const defines=[...(options.state.defines || [])];
    const definesByName=new Map(defines.map((info,index)=>[info.name,index]));
    const conditions=[...(options.conditions ?? options.state.conditions ?? [])];
    const codeParts=[...(options.codeParts ?? options.state.codeParts ?? [])];
    const names=new Set(), controlled=new Set(), targets=new Set();
    const countLimits=new Map();
    function get(name,role) {
      const info=Object.hasOwn(variables,name)?variables[name]:role==='parameter'?defines[definesByName.get(name)]:undefined;
      if (!info || info.role!==role) throw new Error('Группе видимости недоступно имя: '+name);
      return info;
    }
    function update(name,info) {
      if (Object.hasOwn(variables,name)) variables[name]=info;
      else defines[definesByName.get(name)]=info;
    }
    function bind(name,role,condition) {
      const info=get(name,role);
      if (targets.has(name) || info.condition || (role==='parameter' && (info.scope ?? 'instance')!=='instance'))
        throw new Error('Группа видимости: для «'+name+'» уже задана видимость или недоступна область.');
      targets.add(name);
      update(name,{...info,conditionType:'true',condition});
    }
    function controller(group,kind) {
      const info=get(group.selector,'parameter');
      const operand=conditionOperandOptions(info.type);
      if (operand?.kind!==kind || (kind==='number' && !operand.operators.includes('>=')))
        throw new Error('Группа «'+group.name+'»: выберите '+(kind==='boolean'?'булевый':'целочисленный')+' параметр управления.');
      if (info.condition) throw new Error('Параметр управления должен быть виден всегда: '+group.selector);
      controlled.add(group.selector);
    }
    function substitute(source,replacements) {
      const structural=maskCppRawLiterals(source);
      return source.replace(/@(\w+)@/g,(match,key,offset)=>{
        if (structural[offset]!=='@') return match;
        if (!Object.hasOwn(replacements,key) || replacements[key]===undefined)
          throw new Error('Группа видимости: нет значения для @'+key+'@.');
        return replacements[key];
      });
    }
    for (const group of groups) {
      const hasCode=typeof group?.source==='string' && Boolean(group.source.trim());
      if (!group || typeof group.name!=='string' || !group.name.trim() || names.has(group.name) ||
          typeof group.selector!=='string' || (group.source!=null && typeof group.source!=='string') ||
          (hasCode && !codePartPositions('instance',group.section).includes(group.position)))
        throw new Error('Группе видимости нужны уникальное имя и параметр управления; при наличии кода требуется допустимая позиция.');
      names.add(group.name);
      function addBranch(label,operator,value,replacements) {
        const name=`${group.name} · ${label}`;
        conditions.push({name,parts:[{parameter:group.selector,operator,value}]});
        if (hasCode) codeParts.push({name,section:group.section,position:group.position,
          conditionType:'true',condition:name,source:substitute(group.source,replacements),blockLocals:group.kind==='count'});
        return name;
      }
      if (group.kind==='source') {
        controller(group,'boolean');
        if (hasCode && !maskCppRawLiterals(group.source).includes('@value@')) throw new Error('Укажите @value@ для подстановки источника значения.');
        bind(group.valueParameter,'parameter',addBranch('Параметр','==',false,{value:group.valueParameter}));
        bind(group.input,'input',addBranch('Вход','==',true,{value:group.input}));
      } else if (group.kind==='count') {
        controller(group,'number');
        const lists=[['input',group.inputs],['output',group.outputs],['parameter',group.parameters]];
        if (lists.some(([,items])=>!Array.isArray(items) || items.some(name=>typeof name!=='string')))
          throw new Error('Группа видимости: повреждены списки каналов.');
        const max=Math.max(...lists.map(([,items])=>items.length));
        if (!max) throw new Error('Выберите хотя бы один вход, выход или параметр.');
        countLimits.set(group.selector,Math.max(max,countLimits.get(group.selector) || 0));
        for (let i=0; i<max; i++) {
          const members=lists.filter(([,items])=>i<items.length).map(([role,items])=>[role,items[i]]);
          const index=i+1;
          const condition=addBranch('Канал '+index,'>=',index,{...Object.fromEntries(members),index});
          for (const [role,name] of members) bind(name,role,condition);
        }
      } else throw new Error('Неизвестный вид группы видимости: '+group.kind);
    }
    for (const name of controlled) if (targets.has(name))
      throw new Error('Параметр управления должен быть виден всегда: '+name);
    for (const [name,max] of countLimits) {
      const info=get(name,'parameter');
      const input=parameterEditorOptions(info).species==='input';
      const values=input?[info.minimumValue ?? 0,info.maximumValue ?? max]:info.choices?.map(choice=>choice.value) ?? [];
      for (const value of values) {
        const count=BigInt(validateParameterDefault(name,{type:info.type,default:value}));
        if (count<0n || count>BigInt(max)) throw new Error(`Параметр «${name}»: допустимое число каналов от 0 до ${max}.`);
      }
      if (input) update(name,{...info,minimumValue:values[0],maximumValue:values[1]});
    }
    return {...options,conditions,codeParts,state:{...options.state,variables,defines}};
  }
  function guaranteesVisibility(guard,mode,required,requiredMode) {
    if (guard===required && mode===requiredMode) return true;
    if (guard?.tokens.length!==1 || required.tokens.length!==1) return false;
    const [a]=guard.tokens, [b]=required.tokens;
    if (!a.parameter || a.parameter!==b.parameter || a.literalType!==b.literalType) return false;
    const positive=(mode==='true')!==a.not;
    const requiredPositive=(requiredMode==='true')!==b.not;
    if (a.operator===b.operator && a.scalar===b.scalar) return positive===requiredPositive;
    if (!positive || !requiredPositive || a.literalType!=='int' || b.operator!=='>=' ||
        !['==','>=','>'].includes(a.operator)) return false;
    const lowest=BigInt(a.scalar)+(a.operator==='>'?1n:0n);
    return lowest>=BigInt(b.scalar);
  }
  // FIX30: check declared numeric ranges before serializing editable FLProg fields.
  // ESP32 and ESP8266 Arduino use 32-bit int/long and fixed-width uint8_t/16_t/32_t.
  const INTEGRAL_RANGES = Object.freeze({
    'byte': [0n, 255n], 'uint8_t': [0n, 255n],
    'int16_t': [-32768n, 32767n], 'uint16_t': [0n, 65535n],
    'int': [-2147483648n, 2147483647n],
    'long': [-2147483648n, 2147483647n],
    'int32_t': [-2147483648n, 2147483647n],
    'unsigned long': [0n, 4294967295n], 'uint32_t': [0n, 4294967295n]
  });
  function validateParameterDefault(name, info) {
    const type = String(info.type || '');
    const raw = String(info.default == null ? (type === 'String' ? '' : '0') : info.default).trim();
    if (type === 'bool' || type === 'boolean') {
      if (!/^(?:true|false|0|1)$/i.test(raw))
        throw new Error('Параметр ' + name + ': bool допускает только true, false, 0 или 1 (получено: ' + raw + ').');
      return /^(?:true|1)$/i.test(raw) ? 'true' : 'false';
    }
    if (type === 'float' || type === 'double') {
      const value = raw.replace(/[fF]$/, '');
      if (!value || !Number.isFinite(Number(value)) || !/^[+-]?(?:(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)$/.test(value))
        throw new Error('Параметр ' + name + ': ожидается конечное числовое значение, получено ' + raw + '.');
      return value;
    }
    if (type === 'String') return raw.replace(/^['"]|['"]$/g, '');
    if (type === 'char') {
      // A character literal ('A', '\n', '\x41', '\101') is the natural default of a char parameter;
      // FLProg stores numbers, so convert it. Multi-character literals stay rejected.
      const literal = /^'(?:\\(?:([abfnrtv\\'"?])|x([0-9a-fA-F]{1,2})|([0-7]{1,3}))|([^\\'\r\n]))'$/.exec(raw);
      if (literal) {
        const simple = { a: 7, b: 8, f: 12, n: 10, r: 13, t: 9, v: 11, '\\': 92, "'": 39, '"': 34, '?': 63 };
        if (literal[1]) return String(simple[literal[1]]);
        if (literal[2]) return String(parseInt(literal[2], 16));
        if (literal[3]) return String(parseInt(literal[3], 8));
        if (literal[4].charCodeAt(0) > 127) throw new Error('Параметр ' + name + ': символ ' + raw + ' вне ASCII; укажите числовой код.');
        return String(literal[4].charCodeAt(0));
      }
      return normalizeCppIntegerDefault(raw, name); // signedness of char is target-dependent
    }
    const value = normalizeCppIntegerDefault(raw, name);
    const range = INTEGRAL_RANGES[type];
    if (range && (BigInt(value) < range[0] || BigInt(value) > range[1]))
      throw new Error('Параметр ' + name + ' (' + type + '): значение ' + raw + ' вне диапазона ' + range[0] + '..' + range[1] + '.');
    return value;
  }
  // CharDataType in FLProg stores a textual one-character value; a numeric
  // SmallInteger default breaks the parameter tree's displayString method.
  function serializeCharParameter(name, value) {
    const code = Number(value);
    if (!Number.isInteger(code) || code < 32 || code > 126)
      throw new Error('Параметр '+name+': для CharDataType Professional подтверждены печатные символы ASCII (32–126). Для числового кода используйте byte.');
    return String.fromCharCode(code);
  }

  function child(node, name) {
    return Array.from(node.children).find(n => n.getAttribute(nameAttr) === name) || null;
  }
  function required(node, name) {
    const x = child(node, name);
    if (!x) throw new Error('Нет секции FLProg: ' + name);
    return x;
  }
  function children(node, type) {
    return Array.from(node.children).filter(n => n.getAttribute('sixx.type') === type);
  }
  function textOf(node, name, value) {
    const n = required(node, name); n.textContent = String(value); return n;
  }
  function safeIdentifier(name) {
    return /^[A-Za-z_][A-Za-z_0-9]*$/.test(name);
  }

  const physicalPinType = 'UserCodeMultiBlockPhysicalPinParametr';
  const digitalInputCharacteristic = 'UserCodeMultiBlockPhysicalPinDigitalInputCharacteristic class';
  const digitalOutputCharacteristic = 'UserCodeMultiBlockPhysicalPinDigitalOutputCharacteristic class';
  const arrayParamType = 'UserCodeMultiBlockArrayParametr';
  const arraySelectors = Object.freeze(['name', 'size', 'type']);
  const arrayFilters = new Map([
    ['String', ['green', 'r0g31b0']],
    ['int', ['blue', 'r0g0b31']],
    ['unsigned long', ['cyan', 'r0g31b31']]
  ]);

  function physicalPinName(name) {
    return typeof name === 'string' && name === name.trim() && !!name && !/[\u0000-\u001f\ufffe\uffff]/u.test(name);
  }

  function validatePhysicalPins(pins = []) {
    if (!Array.isArray(pins) || pins.some(pin => !pin || !physicalPinName(pin.name) ||
        typeof pin.binding !== 'string' || pin.binding !== pin.binding.trim() || !/^ino2ubi_pin_[A-Za-z_]\w*$/.test(pin.binding) ||
        (pin.characteristic !== 'digital-input' && !(pin.native===true && pin.characteristic==='digital-output')) ||
        (pin.native && !validConditionBinding(pin.conditionType ?? 'none',pin.condition))) || new Set(pins.map(pin => pin.binding)).size !== pins.length ||
        new Set(pins.map(pin => pin.name)).size !== pins.length)
      throw new Error('Повреждены настройки физических пинов: нужны уникальные названия, явные C++-ключи и характеристика «Цифровой вход».');
    return pins;
  }

  function validateSpecialArrays(arrays = []) {
    if (!Array.isArray(arrays) || arrays.some(array => !array || !physicalPinName(array.name) ||
        typeof array.binding !== 'string' || array.binding !== array.binding.trim() ||
        !/^ino2ubi_array_[A-Za-z_]\w*$/.test(array.binding) || !arrayFilters.has(array.filter)) ||
        new Set(arrays.map(array => array.name)).size !== arrays.length ||
        new Set(arrays.map(array => array.binding)).size !== arrays.length)
      throw new Error('Для специальных массивов нужны уникальные названия, ключи с префиксом ino2ubi_array_ и подтверждённый фильтр.');
    return arrays;
  }

  function appendResourceParameter(items, viewItems, name, type, { ard, core, logicalId, linked }) {
    if (!physicalPinName(name)) throw new Error('Введите непустое название параметра.');
    const parameter = ard(items, null, type);
    logicalId(parameter);
    core(parameter, 'name', 'String', name);
    const description = core(parameter, 'description', 'Text');
    core(description, 'string', 'String', '');
    const runs = core(description, 'runs', 'RunArray');
    core(runs, 'runs', 'Array');
    core(runs, 'values', 'Array');
    core(parameter, 'conditionType', 'Symbol', 'none');
    const filters = core(parameter, 'usedFilters', 'OrderedCollection');
    const view = ard(viewItems, null, 'UserCodeMultiBlockEditorUserDataViewTreeElement');
    logicalId(view);
    linked(view, 'object', parameter);
    core(view, 'altName', 'String', '');
    return { parameter, filters };
  }

  function appendPhysicalPin(items, viewItems, name, writer, output=false) {
    const {parameter: pin, filters}=appendResourceParameter(items,viewItems,name,physicalPinType,writer);
    const {ard,linked,digitalInput}=writer;
    if (digitalInput) linked(filters,null,digitalInput);
    return {pin,characteristic:digitalInput || ard(filters,null,output?digitalOutputCharacteristic:digitalInputCharacteristic)};
  }

  // JeeUI2 uses a data-type class in usedFilters. The bound array, including
  // its size and elements, belongs to the FLProg project.
  function arrayFilterClass(type) {
    return arrayFilters.has(type) ? TYPE[type] + ' class' : undefined;
  }

  function fillArrayFilterColor(filter,type,{core,graphics}) {
    const [color,symbol]=arrayFilters.get(type);
    graphics(filter,'color','ColorValue','Graphics.ColorValue '+color);
    core(filter,'colorSymbol','Symbol',symbol);
  }

  function appendSpecialArray(items,view,name,type,writer) {
    const filterType=arrayFilterClass(type);
    if (!filterType) throw new Error('Неподтверждённый фильтр специального массива.');
    const {parameter,filters}=appendResourceParameter(items,view,name,arrayParamType,writer);
    if (writer.arrayFilter) writer.arrayFilter(filters,type);
    else {
      const {ard,core,linked,existingFilter}=writer;
      if (existingFilter) linked(filters,null,existingFilter);
      else {
        const filter=ard(filters,null,filterType);
        ard(core(filter,'instanceCollection','OrderedCollection'),null,TYPE[type]);
        fillArrayFilterColor(filter,type,writer);
      }
    }
    return parameter;
  }
  // A-11: transliterate Cyrillic so a block named «Мой датчик» is not exported as «__________.ubi».
  const CYR = {'а':'a','б':'b','в':'v','г':'g','д':'d','е':'e','ё':'e','ж':'zh','з':'z','и':'i','й':'y','к':'k','л':'l','м':'m','н':'n','о':'o','п':'p','р':'r','с':'s','т':'t','у':'u','ф':'f','х':'h','ц':'ts','ч':'ch','ш':'sh','щ':'sch','ъ':'','ы':'y','ь':'','э':'e','ю':'yu','я':'ya'};
  function translit(text) {
    return String(text).replace(/[А-Яа-яЁё]/g, ch => {
      const low = CYR[ch.toLowerCase()] || '';
      return ch === ch.toLowerCase() ? low : low.charAt(0).toUpperCase() + low.slice(1);
    });
  }
  function sanitizeName(name) {
    return translit(String(name || 'Custom_Block')).replace(/[^A-Za-z0-9_\-]/g, '_').slice(0,90) || 'Custom_Block';
  }
  function ensureXml(doc) {
    if (!doc || doc.querySelector('parsererror') || !doc.documentElement ||
      doc.documentElement.getAttribute('sixx.type') !== 'UserCodeMultiBlockBlockLibraryElement') {
      throw new Error('Образец Code Professional повреждён или недоступен.');
    }
  }
  function inspectCodeLayout(xml, packageScope=false, blockPath) {
    const doc=new DOMParser().parseFromString(xml,'application/xml');
    ensureXml(doc);
    const ids=new Map(Array.from(doc.querySelectorAll('[sixx\\.id]'),node=>[node.getAttribute(idAttr),node]));
    const resolve=node=>ids.get(node?.getAttribute(refAttr))||node;
    const value=(node,name)=>resolve(required(node,name));
    const main=required(doc.documentElement,'mainBlock');
    let owner=main;
    if (!packageScope) {
      owner=required(main,'blockInstancesLibrary');
      if (blockPath) {
        for (const index of blockPath) {
          owner=resolve(required(owner,'items').children[index]);
          if (!owner) break;
        }
      } else {
        owner=children(required(owner,'items'),'UserCodeMultiBlockBlockInstance')[0];
      }
      if (owner?.getAttribute('sixx.type')!=='UserCodeMultiBlockBlockInstance')
        throw new Error('В UBI не найден выбранный блок.');
    }
    const scopes=packageScope?[['common','codeData']]:[['common','commonCodeData'],['instance','codeData']];
    return Object.fromEntries(scopes.map(([scope,field])=>{
      const data=required(owner,field);
      return [scope,Object.fromEntries(CODE_PART_SECTIONS.map(section=>{
        const region=required(data,section+'Section');
        const parts=codePartPositions(scope,section).flatMap(position=>{
          const holder=child(region,section==='function'?'codePart':position==='insert'?'inseptPart':position+'Part');
          return holder?Array.from(required(holder,'items').children,resolve):[];
        });
        return [section,parts.map(part=>{
          const text=Array.from(value(part,'codeText').children,item=>{
            const content=value(item,'value');
            if (value(item,'type').textContent==='plainText') return content.textContent;
            const type=content.getAttribute('sixx.type');
            if (type==='UserCodeMultiBlockUseInCodeUUIDTag') return '<UUID экземпляра>';
            if (type==='UserCodeMultiBlockUseInCodeMultiBlockUUIDTag') return '<UUID мультиблока>';
            return '<'+value(value(content,'object'),'name').textContent+'>';
          }).join('');
          const condition=resolve(child(part,'condition'));
          return {name:value(part,'codeName').textContent,position:value(part,'position').textContent,
            conditionType:value(part,'conditionType').textContent,condition:condition&&value(condition,'name').textContent,text};
        })];
      }))];
    }));
  }
  function createBuilder(template) {
    const doc = new DOMParser().parseFromString(template, 'application/xml');
    ensureXml(doc);
    let next = Math.max(0, ...Array.from(doc.querySelectorAll('[sixx\\.id]')).map(n => Number(n.getAttribute(idAttr)) || 0)) + 1;
    let nextLogicalId = 1 + Math.max(0, ...Array.from(doc.getElementsByTagName(XML_TYPE))
      .filter(n => n.getAttribute(nameAttr)==='id' && n.getAttribute('sixx.type')==='SmallInteger')
      .map(n => Number(n.textContent) || 0));
    const refId = () => String(next++);
    function object(name, type, env, value, identified) {
      const el = doc.createElement(XML_TYPE);
      if (identified !== false) el.setAttribute(idAttr, refId());
      if (name !== null && name !== undefined) el.setAttribute(nameAttr, name);
      if (type) el.setAttribute('sixx.type', type);
      if (env) el.setAttribute('sixx.env', env);
      if (value !== undefined && value !== null) el.textContent = String(value);
      return el;
    }
    function add(parent, name, type, env, value, identified) {
      const n=object(name,type,env,value,identified); if (parent) parent.appendChild(n);return n;
    }
    function core(parent,name,type,value,identified) {
      return add(parent,name,type,'Core',value,identified);
    }
    function ard(parent,name,type,identified) {
      return add(parent,name,type,'Arduino',undefined,identified);
    }
    function bool(parent,name,val) {
      return core(parent,name,val?'True':'False',undefined,false);
    }
    function linked(parent,name,target) {
      const n=object(name,null,null,null,false);
      n.setAttribute(refAttr, target.getAttribute(idAttr));parent.appendChild(n);return n;
    }
    function logicalId(parent) {
      // Temporary values are unique within this template. Export assigns fresh logical IDs.
      core(parent,'id','SmallInteger',nextLogicalId++);
    }
    const knownDataTypes = new Map();
    function dataType(parent,t,field='type') {
      const ty=TYPE[t];
      if (!ty) throw new Error('Тип ' + t + ' пока не поддерживается в Code Professional');
      // SIXX stores a datatype class once and shares it by reference, as in real FLProg exports.
      if (knownDataTypes.has(ty)) return linked(parent,field,knownDataTypes.get(ty));
      const el=ard(parent,field,ty+' class');
      const coll=core(el,'instanceCollection','OrderedCollection');
      ard(coll,null,ty);
      knownDataTypes.set(ty,el);
      return el;
    }
    function plain(text) {
      const n=ard(null,null,'UserCodeMultiBlockEditorCodeObject');
      core(n,'value','String',text);
      core(n,'type','Symbol','plainText');
      bool(n,'isComment',false);
      core(n,'keys','OrderedCollection');
      bool(n,'isTextConstant',false);
      return n;
    }
    const embeddedCodeObjects = new Set();
    const emittedDataTypes = new Set();
    const firstTagForContact = new Map();
    const comparatorClasses=new Map();
    const logicalOperatorSymbols=new Map();
    const movable=new Set();
    let digitalInput, digitalOutput;
    const sharedSymbolOwners=new Map();
    function createScope(owner,parent=null) {
      const mainScope=owner.getAttribute('sixx.type')==='UserCodeMultiBlock';
      const userIO = new Map(), userParams = new Map(parent?.userParams), userVars = new Set(), userFunctions = new Set();
      const userMacros=new Map(), userTypes=new Set(), recordTypes=new Set(), enumMembers=new Map();
      const parameterInfo = new Map(parent?.parameterInfo);
      const contactConditions = new Map();
      const expressionOutputs = new Map();
      const commonSymbols = new Set(parent?.commonSymbols);
      const commonTypes=new Set(parent?.commonTypes);
      const commonValues=new Set(parent?.commonValues);
      let conditions = new Map();
      function checkInheritedName(name) {
        if (parent?.userParams.has(name) || parent?.commonSymbols.has(name))
          throw new Error('Code Professional: имя уже объявлено в общей области мультиблока: '+name);
      }
      function addCommonSymbol(name) {
        checkInheritedName(name);
        if (!safeIdentifier(name) || userVars.has(name) || userFunctions.has(name) ||
            userIO.has(name) || userParams.has(name)) {
          throw new Error('Code Professional: недопустимое или занятое имя общего кода: '+name);
        }
        if (sharedSymbolOwners.has(name) && sharedSymbolOwners.get(name)!==owner)
          throw new Error('Code Professional: одинаковое имя общего кода у двух блоков: '+name);
        sharedSymbolOwners.set(name,owner);
        commonSymbols.add(name);
      }
      function inputOutput(instance, name, info, expression, nativeTokens, nativeName, nativeStoredOutputCode) {
        checkInheritedName(name);
        if (!safeIdentifier(name)) throw new Error('Неверное имя контакта C++: ' + name);
        const inputs = info.role === 'input';
        const {conditionType='none',condition}=info;
        if (!validConditionBinding(conditionType,condition))
          throw atSetting(new Error('Контакт '+name+': недопустимое условие или режим видимости.'),
            'FLPROG-CONTACT-VISIBILITY', { kind:'contact', name }, 'Выберите доступное условие видимости или режим «Всегда».');
        const lib=required(instance,inputs?'inputsLibrary':'outputsLibrary');
        const items=required(lib,'items');
        const io=ard(items,null,'UserCodeMultiBlockInputOutput');
        logicalId(io);
        bool(io,'isInput',inputs);
        if (nativeName!==undefined && (typeof nativeName!=='string' || !nativeName || /[\u0000-\u001f]/u.test(nativeName)))
          throw new Error('Некорректное исходное имя нативного контакта.');
        core(io,'name','String',nativeName ?? name);
        dataType(io,info.type);
        bool(io,'hasVariable',expression===undefined);
        if (!inputs) {
          const code=core(io,'code','OrderedCollection');
          if (expression===undefined) {
            if (nativeStoredOutputCode) {
              if (!Array.isArray(nativeStoredOutputCode) || nativeStoredOutputCode.some(token=>typeof token?.text!=='string'))
                throw new Error('Некорректное сохранённое выражение контакта '+name+'.');
              writeNativeTokens(nativeStoredOutputCode,code,instance,false,name);
            } else code.appendChild(plain(''));
          }
          else expressionOutputs.set(io,{name,expression,code,nativeTokens});
        }
        core(io,'useInCodeTags','OrderedCollection');
        core(io,'conditionType','Symbol',conditionType);
        core(io,'label','String',info.alias ?? name);
        bool(io,'conditionIsAvalible',conditionType!=='none');
        movable.add(io);
        userIO.set(name,io);
        if (conditionType!=='none') contactConditions.set(io,{name,condition});
      }
      const parameterFolders = new Map();
      function parameterItems(library,path) {
        let items=required(library,'items');
        for (const name of path) {
          let folders=parameterFolders.get(items);
          if (!folders) parameterFolders.set(items,folders=new Map());
          if (!folders.has(name)) {
            const folder=ard(items,null,'UserCodeMultiBlockLibraryesFolder');
            logicalId(folder);
            core(folder,'name','String',name);
            const contents=core(folder,'items','OrderedCollection');
            linked(folder,'library',library);
            folders.set(name,contents);
          }
          items=folders.get(name);
        }
        return items;
      }
      function parameterDescription(p,description,format) {
        const text=String(description || '').replace(/\r\n?/g,'\n');
        if (!text && format!=='text') {
          core(p,'description','String','');
          return;
        }
        // FLProg's parameter editor stores descriptions as Text with character runs.
        const desc=core(p,'description','Text');
        core(desc,'string','String',text);
        const runs=core(desc,'runs','RunArray');
        const lengths=core(runs,'runs','Array');
        const values=core(runs,'values','Array');
        if (text) {
          core(lengths,null,'SmallInteger',text.length);
          core(values,null,'UndefinedObject',undefined,false);
        }
      }
      function parameterChoices(species,name,info,value,valueType) {
        const boolean=valueType==='Boolean';
        const defaults=BOOLEAN_CHOICES;
        let values=defaults;
        if (info.choices != null) {
          if (!Array.isArray(info.choices) || info.choices.length<2)
            throw new Error('Параметр '+name+': требуется минимум два варианта выбора.');
          if (info.species==='radio' && info.choices.length>10)
            throw new Error('Параметр '+name+': переключатель поддерживает не более десяти вариантов.');
          const normalized=new Set();
          values=Array.from(info.choices,choice=>{
            if (!choice || choice.value==null || !String(choice.label||'').trim())
              throw new Error('Параметр '+name+': пустая подпись или отсутствует значение варианта.');
            const optionValue=info.type==='char' ? (info.nativeCharChoices === true ? String(choice.value) :
              serializeCharParameter(name,validateParameterDefault(name,{...info,default:choice.value}))) :
              info.species && valueType==='String' ? String(choice.value) : validateParameterDefault(name,{...info,default:choice.value});
            if (normalized.has(optionValue))
              throw new Error('Параметр '+name+': дублируется значение '+optionValue);
            normalized.add(optionValue);
            return {value:optionValue,label:String(choice.label)};
          });
          if (!normalized.has(value))
            throw new Error('Параметр '+name+': значение по умолчанию '+value+' отсутствует в choices.');
        }
        const choices=core(species,'choices','OrderedCollection');
        const booleans=core(species,'booleanChoices','OrderedCollection');
        function addChoices(items,options,type,selected) {
          for (const option of options) {
            const choice=ard(items,null,'UserCodeMultiBlockComboBoxParametrSpeciesChoice');
            logicalId(choice);
            bool(choice,'isDefault',option.value===selected);
            core(choice,'text','String',option.label);
            if (type==='Boolean') bool(choice,'value',option.value==='true');
            else core(choice,'value',type,option.value);
          }
        }
        if (info.species && boolean) {
          addChoices(booleans,values,'Boolean',value);
        } else {
          // Preserve the layout of existing exports that omit the species.
          addChoices(choices,values,valueType,value);
          const legacyBoolean=boolean && info.choices==null;
          addChoices(booleans,legacyBoolean?defaults:defaults.map(option=>({...option,label:''})),
            'Boolean',legacyBoolean?value:null);
        }
      }
      function parameterLimits(species,name,info,value,valueType) {
        const limits={};
        for (const field of ['maximumValue','minimumValue']) {
          if (info[field]==null) continue;
          const bound=valueType==='Float'?normalizeCppIntegerDefault(String(info[field]),name):
            validateParameterDefault(name,{...info,default:info[field]});
          if (!Number.isSafeInteger(Number(bound)))
            throw new Error('Параметр '+name+': недопустимая целая граница.');
          limits[field]=bound;
        }
        const numeric=valueType==='Float'?Number:BigInt;
        const actual=numeric(value);
        if ((limits.maximumValue!==undefined && actual>numeric(limits.maximumValue)) ||
            (limits.minimumValue!==undefined && actual<numeric(limits.minimumValue)))
          throw new Error('Параметр '+name+': значение по умолчанию вне заданных границ.');
        for (const [field,bound] of Object.entries(limits)) core(species,field,'SmallInteger',bound);
      }
      function parameter(instance,name,info) {
        if (!safeIdentifier(name)) throw new Error('Неверное имя параметра C++: '+name);
        checkInheritedName(name);
        const {scope=mainScope?'common':'instance',folder=[],descriptionFormat='string',isInsertWithoutBrackets=false,
          conditionType='none',condition}=info;
        const type=TYPE[info.type];
        const boolean=type==='BooleanDataType';
        const valueType=boolean?'Boolean':['StringDataType','CharDataType'].includes(type)?'String':type==='FloatDataType'?'Float':'SmallInteger';
        const {forms,species:speciesName}=parameterEditorOptions(info);
        const form=Object.hasOwn(forms,speciesName)?forms[speciesName]:null;
        const hasLimits=info.maximumValue!=null || info.minimumValue!=null;
        if (!['common','instance'].includes(scope) || (mainScope && scope!=='common') || !Array.isArray(folder) ||
            folder.some(name=>typeof name!=='string' || !name.trim()) || (scope==='common' && folder.length) ||
            !['string','text'].includes(descriptionFormat) || !validConditionBinding(conditionType,condition) ||
            typeof isInsertWithoutBrackets!=='boolean' || (isInsertWithoutBrackets && valueType!=='String') ||
            !form || (!form.choices && info.choices!=null) || (hasLimits && !form.limits) ||
            (info.checkboxText!==undefined && (speciesName!=='checkbox' || typeof info.checkboxText!=='string'))) {
          throw atSetting(new Error('Параметр '+name+': несовместимые свойства или неподтверждённая разновидность.'),
            'FLPROG-PARAMETER-PROPERTIES', { kind:'parameter', name }, 'Сверьте тип, форму, границы и привязку видимости параметра.');
        }
        const common=scope==='common';
        const library=required(instance,common?'commonParametrsLibrary':'instanceParametrsLibrary');
        const p=ard(parameterItems(library,folder),null,'UserCodeMultiBlockStandartParametr');
        logicalId(p);
        core(p,'name','String',info.alias || name);
        parameterDescription(p,info.description,descriptionFormat);
        core(p,'conditionType','Symbol',conditionType);
        if (conditionType!=='none') bool(p,'conditionIsAvalible',true);
        dataType(p,info.type);
        let value=validateParameterDefault(name,info);
        if (info.nativeQuotedString===true) {
          if (type!=='StringDataType' || speciesName!=='input' || !isInsertWithoutBrackets)
            throw new Error('Изменён формат нативного строкового параметра '+name+'.');
          value=root.ino2ubiReverseProject.decodeNativeStringDefault(info.default);
        }
        if (info.nativeSelectedString===true && type==='StringDataType')
          value=root.ino2ubiReverseProject.decodeNativeStringDefault(info.default);
        if (info.nativeCharChoices===true) {
          if (type!=='CharDataType' || !['radio','select'].includes(speciesName) || !Array.isArray(info.choices) ||
              !info.choices.every(choice=>/^[\x20-\x7e]$/.test(choice.value)) || Number(value)<32 || Number(value)>126)
            throw new Error('Неподдерживаемые нативные символьные варианты параметра '+name+'.');
        }
        if (type==='CharDataType') value=serializeCharParameter(name,value);
        const species=ard(p,'parametrSpecies',PARAMETER_SPECIES.get(speciesName));
        logicalId(species);
        if (speciesName==='input') {
          core(species,'defaultValue',valueType,value);
          if (hasLimits) parameterLimits(species,name,info,value,valueType);
        } else if (speciesName==='checkbox') {
          bool(species,'isEnabledByDefault',value==='true');
          core(species,'text','String',info.checkboxText ?? info.alias ?? name);
        } else {
          if (!boolean && info.choices==null) throw new Error('Параметр '+name+': требуется список вариантов.');
          parameterChoices(species,name,info,value,valueType);
        }
        bool(p,'isInsertWithoutBrackets',isInsertWithoutBrackets);
        if (!mainScope) {
          const viewItems=required(required(instance,'userDataParametrsView'),'items');
          const view=ard(viewItems,null,'UserCodeMultiBlockEditorUserDataViewTreeElement');
          logicalId(view);linked(view,'object',p);
          core(view,'altName','String','');
        }
        userParams.set(name,p);
        parameterInfo.set(name,{type:info.type,common,conditionType,condition,owner,nativeLiteralString:info.nativeLiteralString===true});
        movable.add(p);
      }
      function ensureTypeIsDefinedBeforeUse(target) {
        const node=child(target,'type');
        if (!node) return;
        const declaredId=node.getAttribute(idAttr);
        if (declaredId) {emittedDataTypes.add(declaredId);return;}
        const typeRef=node.getAttribute(refAttr);
        if (!typeRef || emittedDataTypes.has(typeRef)) return;
        const original=Array.from(knownDataTypes.values()).find(t=>t.getAttribute(idAttr)===typeRef);
        if (!original || !original.parentNode) throw new Error('Не найдено описание типа контакта или параметра.');
        const oldParent=original.parentNode;
        const ref=object(original.getAttribute(nameAttr),null,null,null,false);
        ref.setAttribute(refAttr,typeRef);
        oldParent.replaceChild(ref,original);
        original.setAttribute(nameAttr,'type');
        target.replaceChild(original,node);
        emittedDataTypes.add(typeRef);
      }
      function connectCodeTagToObject(tag, target) {
        const oid=target.getAttribute(idAttr);
        if (!oid) throw new Error('Контакт или параметр без SIXX ID.');
        if (embeddedCodeObjects.has(oid)) {
          linked(tag,'object',target);
          return;
        }
        // A compiled Code Professional tag must OWN its first object definition.
        // Otherwise FLProg can deserialize its object as nil, then crash at #isInput.
        // Replace the definition in the instance library with an idref, exactly like
        // real SHT3x/NTC UBI examples. Subsequent tags share the existing definition.
        const holder=target.parentNode;
        if (!holder) throw new Error('Контакт или параметр не прикреплён к библиотеке блока.');
        ensureTypeIsDefinedBeforeUse(target);
        const ref=object(null,null,null,null,false);
        ref.setAttribute(refAttr,oid);
        holder.replaceChild(ref,target);
        target.setAttribute(nameAttr,'object');
        tag.appendChild(target);
        embeddedCodeObjects.add(oid);
      }
      function newTag(o,io,key) {
        const contactId=o.getAttribute(idAttr);
        const previous=io && firstTagForContact.get(contactId);
        const edit=ard(null,null,'UserCodeMultiBlockEditorCodeObject');
        if (previous) {
          // Reusing the same canonical tag keeps the code graph valid without
          // forward sixx.idref entries inside the first embedded contact.
          linked(edit,'value',previous);
        } else {
          const characteristic=physicalPinFilters.get(o);
          const selector=arrayTags.get(key);
          const tag=ard(null,'value',io?'UserCodeMultiBlockUseInCodeInputOutputTag':characteristic?
            'UserCodeMultiBlockUseInCodePhysicalPinParametrTag':selector?
            'UserCodeMultiBlockUseInCodeArrayParametrTag':'UserCodeMultiBlockUseInCodeStandartParametrTag');
          logicalId(tag);
          connectCodeTagToObject(tag,o);
          if (characteristic) linked(tag,'type',characteristic);
          if (selector) core(tag,'type','Symbol',selector);
          if (io) {
            firstTagForContact.set(contactId,tag);
            linked(required(o,'useInCodeTags'),null,tag);
            // Expression outputs can be rendered before code that is stored
            // earlier in SIXX. Serialize both the tag and its contact at their
            // first use, including when it is a contact-library membership.
            movable.add(tag);
          }
          edit.appendChild(tag);
        }
        core(edit,'type','Symbol','codeTag');
        bool(edit,'isComment',false);
        bool(edit,'isTextConstant',false);
        return edit;
      }
      function uuidTag(instance) {
        const type=instance?'UserCodeMultiBlockUseInCodeUUIDTag':'UserCodeMultiBlockUseInCodeMultiBlockUUIDTag';
        const tag=ard(null,'value',type);
        logicalId(tag);
        if (instance) linked(tag,'object',instance);
        const edit=ard(null,null,'UserCodeMultiBlockEditorCodeObject');
        edit.appendChild(tag);core(edit,'type','Symbol','codeTag');
        bool(edit,'isComment',false);bool(edit,'isTextConstant',false);
        return edit;
      }
      const temporaryTags=new Map();
      function temporaryTag(token,common) {
        if (common || !Number.isInteger(token.key) || token.key<0 || !RECOGNIZED.has(token.type))
          throw new Error('Некорректный нативный тег временной переменной.');
        const edit=ard(null,null,'UserCodeMultiBlockEditorCodeObject');
        const existing=temporaryTags.get(token.key);
        if (existing) {
          if (existing.type!==token.type) throw new Error('Тип временной переменной изменён.');
          linked(edit,'value',existing.node);
        } else {
          const node=ard(edit,'value','UserCodeMultiBlockUseInCodeTemporaryVariablesTag');
          logicalId(node);
          dataType(node,token.type);
          ensureTypeIsDefinedBeforeUse(node);
          temporaryTags.set(token.key,{node,type:token.type});
          movable.add(node);
        }
        core(edit,'type','Symbol','codeTag');
        bool(edit,'isComment',false);bool(edit,'isTextConstant',false);
        return edit;
      }
      function writeNativeTokens(tokens,code,instance,common,name,checkVisibility) {
        for (const token of tokens) {
          if (typeof token.text==='string') {
            const object=plain(token.text);
            if (token.isComment) required(object,'isComment').setAttribute('sixx.type','True');
            if (token.isTextConstant) required(object,'isTextConstant').setAttribute('sixx.type','True');
            code.appendChild(object);
          } else {
            let edit;
            if (token.kind==='instance-uuid' && !common) edit=uuidTag(instance);
            else if (token.kind==='multiblock-uuid') edit=uuidTag(null);
            else if (token.kind==='temporary') edit=temporaryTag(token,common);
            else {
              const contact=token.kind==='contact', target=(contact?userIO:userParams).get(token.name);
              const info=parameterInfo.get(token.name);
              if ((common && (contact || !info?.common)) || !['contact','parameter','physical-pin'].includes(token.kind) ||
                  !target || (token.kind==='physical-pin' && !info?.physicalPin))
                throw new Error('Нативный фрагмент '+name+': отсутствует ссылка '+token.name+'.');
              checkVisibility?.(token.name);
              edit=newTag(target,contact,token.name);
            }
            if (token.isComment) required(edit,'isComment').setAttribute('sixx.type','True');
            if (token.isTextConstant) required(edit,'isTextConstant').setAttribute('sixx.type','True');
            code.appendChild(edit);
          }
        }
      }
      function watchedNames() {
        return new Set([...userIO.keys(),...userParams.keys(),...userVars,...userFunctions,...userTypes,...commonSymbols]);
      }
      function isGlobalValue(name) {
        return userIO.has(name) || userParams.has(name) || userVars.has(name) || userFunctions.has(name) || commonValues.has(name);
      }
      function analyzeLocals(source,protectedNames,region) {
        return cppLocalBindings(source,watchedNames(),protectedNames,region,isGlobalValue,recordTypes);
      }
      function partsFromCode(text,items,instance,common,
                             {protectedNames,protectedOffsets,region,isolateLocals=false,macro,checkVisibility,blockLocals,bodyRange}={}) {
        const source=bodyRange?.context.source ?? String(text || '');
        const rangeStart=bodyRange?.start ?? 0, rangeEnd=bodyRange?.end ?? source.length;
        const symbols=watchedNames();
        const locals=bodyRange?.context.locals ?? (region?analyzeLocals(source,protectedNames,region):null);
        const isValueName=locals?.isValueName || (name=>symbols.has(name));
        const tokens=bodyRange?.context.tokens ?? cppTokens(source);
        const localBlock=blockLocals && region==='body' && tokens.some(({text,pos})=>locals.binding(text,pos)?.at===pos);
        if (localBlock) items.appendChild(plain('{\n'));
        const directives=userMacros.size && source.includes('#')?cppDirectives(source):[];
        let directiveIndex=0;
        let cursor=rangeStart;
        for (let i=0;i<tokens.length;i++) {
          const {text:key,pos}=tokens[i];
          if (pos<rangeStart) continue;
          if (pos>=rangeEnd) break;
          if (protectedOffsets?.has(pos)) continue;
          const managedMacro=userMacros.get(key);
          const ownMacro=macro?.name===key && tokens[i-1]?.text==='define';
          if (macro && !ownMacro && macro.parameters?.has(key)) continue;
          if (managedMacro) {
            while (directives[directiveIndex]?.end<=pos) directiveIndex++;
            const hit=directives[directiveIndex];
            const directive=hit?.position<=pos?hit:undefined;
            if (directive?.kind!=='include' && (ownMacro || cppMacroReference(managedMacro,tokens,i,directive?.kind))) {
              if (common) throw new Error('Code Professional: общий код использует макрос экземпляра '+key);
              items.appendChild(plain(source.slice(cursor,pos)+key+'_'));
              items.appendChild(uuidTag(instance));
              cursor=pos+key.length;
              continue;
            }
          }
          if (macro) {
            if (!ownMacro && symbols.has(key) && cppNameAccess(tokens,i,isValueName)!=='member') checkVisibility?.(key);
            // The safety check has confirmed direct expansion of such a
            // replacement against an ordinary instance global.
            if (ownMacro || !macro.allowGlobalReplacement || !userVars.has(key)) continue;
          }
          if (!symbols.has(key) && !isolateLocals) continue;
          let access=cppNameAccess(tokens,i,isValueName,userTypes.has(key)||commonTypes.has(key));
          if (access==='member' && tokens[i-1]?.text==='::' && enumMembers.get(tokens[i-2]?.text)?.has(key) &&
              cppNameAccess(tokens,i-2,isValueName,true)!=='member') access='global';
          if (access==='member') continue;
          const binding=access==='plain' && (locals?.binding(key,pos) ||
            (protectedNames?.has(key) && {rename:false}));
          if (binding && (!isolateLocals || !binding.rename || key.startsWith('__ino2ubi_string_'))) continue;
          if (!binding && !symbols.has(key)) continue;
          if (!binding && locals?.isCapture(pos)) {
            const line=source.slice(0,pos).split('\n').length;
            throw new Error('Code Professional: строка фрагмента '+line+', «'+key+'»: прямой захват глобального имени в лямбде.');
          }
          const instanceSymbol=!binding && (userFunctions.has(key) || userVars.has(key) || userTypes.has(key));
          const contact=!binding && userIO.has(key);
          const parameter=!binding && userParams.has(key);
          if (parameter && parameterInfo.get(key)?.nativeLiteralString &&
              (['.','->','=','+=','-=','*=','/=','%=','&=','|=','^=','<<=','>>=','++','--'].includes(tokens[i+1]?.text) ||
                ['++','--'].includes(tokens[i-1]?.text)))
            throw new Error('Code Professional: нативный строковый параметр '+key+
              ' подставляется как неизменяемый литерал. Для операций Arduino String создайте явный объект.');
          if (common && (instanceSymbol || contact || (parameter && !parameterInfo.get(key).common))) {
            throw new Error('Code Professional: общий код ссылается на имя экземпляра: '+key);
          }
          if (contact || parameter) checkVisibility?.(key);
          // FLProg tags expand to expressions, so leading :: is not part of the replacement.
          const start=access==='global' && (contact || parameter)?tokens[i-1].pos:pos;
          items.appendChild(plain(source.slice(cursor,start)));
          if (!binding && commonSymbols.has(key)) {
            items.appendChild(plain(key));
            items.appendChild(uuidTag());
          } else if (binding || instanceSymbol) {
            items.appendChild(plain(key+'_'));
            items.appendChild(uuidTag(instance));
          } else items.appendChild(newTag(userIO.get(key)||userParams.get(key),contact,key));
          cursor=pos+key.length;
        }
        items.appendChild(plain(source.slice(cursor,rangeEnd)+(bodyRange?'\n':localBlock?'}\n':'')));
      }
      const pendingParts = new Map();
      function validateForeignNames(names, message) {
        if (!names.size) return;
        for (const [part, {source,verbatim,chunks,diagnosticTarget}] of pendingParts) {
          if (verbatim) continue;
          const section=required(part,'section').textContent;
          const region=section==='setup'||section==='loop'?'body':'functions';
          for (const chunk of chunks || [{text:source,region}]) {
            const body=chunk.bodyRange;
            const text=body?.context.source ?? chunk.text;
            const tokens=body?.context.tokens ?? cppTokens(text);
            const contains=pos=>!body || (body.start<=pos && pos<body.end);
            if (!tokens.some(token=>contains(token.pos) && names.has(token.text))) continue;
            const locals=cppLocalBindings(text,names,chunk.protectedNames,chunk.region,isGlobalValue);
            const includes=text.includes('#')?cppDirectives(text).filter(d=>d.kind==='include'):[];
            for (const [index,{text,pos}] of tokens.entries()) {
              if (!contains(pos) || !names.has(text) || chunk.protectedOffsets?.has(pos) ||
                  (chunk.macro?.parameters?.has(text) && !(chunk.macro.name===text && tokens[index-1]?.text==='define')) ||
                  includes.some(d=>d.position<=pos && pos<d.end)) continue;
              const access=cppNameAccess(tokens,index,locals.isValueName);
              if (access!=='member' && (access!=='plain' || !locals.binding(text,pos))) {
                const error = new Error(message+text);
                if (diagnosticTarget && !chunks) throw atSetting(error, 'FLPROG-CODE-SCOPE',
                  { ...diagnosticTarget, source, offset:pos }, 'Используйте имя из текущей области или объявите его в общей области пакета.');
                throw error;
              }
            }
          }
        }
      }
      function codePart(instance, sectionName, position, codeName, source,
                        {common=false, isolateLocals=false, verbatim=false, conditionType='none', condition, chunks, blockLocals, diagnosticTarget,nativeTokens,nativeHiddenInclude=false}={}) {
        if (!String(source || '').trim() && !nativeTokens) return;
        // FIX29: FLProg concatenates code fragments from adjacent instances
        // verbatim. A terminal newline prevents `}NextStatement` and, more
        // importantly, prevents a trailing // comment from swallowing the
        // first statement of the next instance. No C++ expression is rewritten.
        source=String(source).replace(/\s+$/, '')+'\n';
        const partData=required(instance,common&&!mainScope?'commonCodeData':'codeData');
        const section=required(partData,sectionName+'Section');
        const holderName=sectionName==='function'?'codePart':position==='insert'?'inseptPart':position+'Part';
        const holder=required(section,holderName);
        const items=required(holder,'items');
        const part=ard(items,null,'UserCodeMultiBlockCodePartsInstance');
        logicalId(part);
        core(part,'codeText','OrderedCollection');
        core(part,'conditionType','Symbol',conditionType);
        core(part,'codeName','String',codeName);
        bool(part,'isCommon',common);bool(part,'isMain',mainScope);
        core(part,'position','Symbol',position);
        core(part,'section','Symbol',sectionName);
        if (conditionType!=='none') bool(part,'conditionIsAvalible',true);
        bool(part,'isNotViewInclude',nativeHiddenInclude);
        pendingParts.set(part,{source,common,isolateLocals,verbatim,conditionType,condition,chunks,blockLocals,diagnosticTarget,nativeTokens});
      }
      function conditionSpecs(definitions) {
        const specs=new Map(parent?.conditions);
        for (const definition of definitions) {
          const {name,nativeName,scope=mainScope?'common':'instance',parts}=definition || {};
          if (typeof name!=='string' || !name.trim() || specs.has(name) ||
              (nativeName!==undefined && (typeof nativeName!=='string' || /[\u0000-\u001f]/u.test(nativeName))) ||
              !['common','instance'].includes(scope) || (mainScope && scope!=='common') ||
              !Array.isArray(parts) || parts.length%2!==1) {
            throw atSetting(new Error('Code Professional: неверное или повторное определение условия: '+name),
              'FLPROG-CONDITION', { kind:'condition', name }, 'Проверьте имя, область и выражение условия.');
          }
          const common=scope==='common';
          const dependencies=new Set();
          function parseComparison(item) {
            const {parameter,operator='==',value,not=false,nativeValueType}=item || {};
            const info=parameterInfo.get(parameter);
            if (!info || info.physicalPin || info.specialArray || (common && !info.common))
              throw new Error('Code Professional: условию недоступен параметр: '+parameter);
            const options=conditionOperandOptions(info.type);
            if (!options?.operators.includes(operator) ||
                typeof not!=='boolean' || value==null || !['string','number','boolean','bigint'].includes(typeof value)) {
              throw new Error('Code Professional: неподдерживаемое сравнение в условии: '+name);
            }
            if (options.kind==='string' && typeof value!=='string')
              throw new Error('Code Professional: условию требуется строковое значение: '+name);
            if (options.kind==='char' && (typeof value!=='string' || !/^[\x20-\x7e]$/.test(value)))
              throw new Error('Code Professional: условию требуется один печатный символ ASCII: '+name);
            const text=['string','char'].includes(options.kind);
            const scalar=text?value:validateParameterDefault(parameter,{type:info.type,default:value});
            let literalType=options.kind==='number'?'int':info.type;
            if (nativeValueType !== undefined) {
              const nativeType=Object.keys(TYPE).find(type=>TYPE[type]===nativeValueType);
              const nativeOptions=conditionOperandOptions(nativeType);
              if (!nativeOptions || nativeOptions.kind!==options.kind)
                throw new Error('Code Professional: неподдерживаемый нативный тип значения условия');
              if (!text) validateParameterDefault(parameter,{type:nativeType,default:value});
              literalType=nativeType;
            }
            dependencies.add(parameter);
            return {parameter,operator,scalar,not,literalType,text};
          }
          function parseParts(items,insideGroup=false) {
            return Array.from(items,(item,index)=>{
              if (index%2) {
                if (!CONDITION_LINKS.includes(item))
                  throw new Error('Code Professional: неподтверждённый логический оператор: '+item);
                return item;
              }
              if (!item || !Object.prototype.hasOwnProperty.call(item,'parts')) return parseComparison(item);
              const {parts,not=false}=item;
              if (insideGroup || !Array.isArray(parts) || parts.length<3 || parts.length%2!==1 ||
                  typeof not!=='boolean' || Object.prototype.hasOwnProperty.call(item,'parameter'))
                throw new Error('Code Professional: неверная группа подусловий: '+name);
              return {tokens:parseParts(parts,true),not};
            });
          }
          let tokens;
          try { tokens=parseParts(parts); }
          catch (error) { throw atSetting(error, 'FLPROG-CONDITION', { kind:'condition', name },
            'Выберите доступный параметр, оператор и значение соответствующего типа.'); }
          specs.set(name,{name,nativeName,common,tokens,dependencies,node:null,owner});
        }
        return specs;
      }
      function renderCode(instance,definitions,checkGroupVisibility) {
        const warnings=new Set();
        const specs=conditionSpecs(definitions);
        conditions=specs;
        function resolveCondition(name,common,error) {
          const spec=specs.get(name);
          if (!spec || (common && !spec.common)) throw new Error(error);
          return spec;
        }
        const visibility=new Map();
        for (const [name,info] of parameterInfo) {
          if (info.owner!==owner || info.conditionType==='none') continue;
          let spec;
          try { spec=resolveCondition(info.condition,info.common,'Code Professional: параметру недоступно условие видимости: '+name); }
          catch (error) { throw atSetting(error, 'FLPROG-PARAMETER-VISIBILITY', { kind:'parameterVisibility', name },
            'Выберите условие из области видимости параметра или режим «Всегда».'); }
          visibility.set(name,spec);
        }
        const active=new Set();
        const checked=new Set();
        function checkVisibility(name) {
          if (!visibility.has(name) || checked.has(name)) return;
          if (active.has(name)) throw new Error('Code Professional: цикл видимости параметра: '+name);
          active.add(name);
          for (const dependency of visibility.get(name).dependencies) checkVisibility(dependency);
          active.delete(name);
          checked.add(name);
        }
        for (const name of visibility.keys()) checkVisibility(name);
        const contactVisibility=new Map();
        for (const [io,{name,condition}] of contactConditions) {
          let spec;
          try { spec=resolveCondition(condition,false,'Code Professional: контакту недоступно условие видимости: '+name); }
          catch (error) { throw atSetting(error, 'FLPROG-CONTACT-VISIBILITY', { kind:'contact', name },
            'Выберите условие, доступное в этом блоке, или режим «Всегда».'); }
          contactVisibility.set(name,{io,spec});
        }
        function writeOperator(parts,value) {
          const operator=ard(parts,null,'UserCodeMultiBlockConditionOperator');
          logicalId(operator);
          if (value) {
            const symbol=logicalOperatorSymbols.get(value);
            if (symbol) linked(operator,'operator',symbol);
            else logicalOperatorSymbols.set(value,core(operator,'operator','Symbol',value));
          }
        }
        function writeSubCondition(parts,token) {
          const sub=ard(parts,null,'UserCodeMultiBlockSubCondition');
          logicalId(sub);
          if (TYPE[token.literalType]==='BooleanDataType') bool(sub,'value',token.scalar==='true');
          else core(sub,'value',token.text?'String':'SmallInteger',token.scalar);
          bool(sub,'isNot',token.not);
          const operand=ard(sub,'operand','UserCodeMultiBlockUseInCodeStandartParametrTag');
          logicalId(operand);
          const param=userParams.get(token.parameter);
          if (param.compareDocumentPosition(operand) & Node.DOCUMENT_POSITION_FOLLOWING)
            linked(operand,'object',param);
          else connectCodeTagToObject(operand,param);
          const comparator=comparatorClasses.get(token.operator);
          if (comparator) linked(sub,'operator',comparator);
          else comparatorClasses.set(token.operator,ard(sub,'operator',CONDITION_OPERATORS.get(token.operator)));
          dataType(sub,token.literalType,'valueType');
          bool(sub,'tagIsAvalible',true);
        }
        function writeParts(parent,tokens) {
          const parts=core(parent,'conditionParts','OrderedCollection');
          writeOperator(parts);
          for (const token of tokens) {
            if (typeof token==='string') writeOperator(parts,token);
            else if (token.tokens) {
              const group=ard(parts,null,'UserCodeMultiBlockConditionGroup');
              logicalId(group);
              core(group,'name','String','');
              writeParts(group,token.tokens);
              bool(group,'isNot',token.not);
            } else writeSubCondition(parts,token);
          }
          writeOperator(parts);
        }
        function writeCondition(parent,field,spec) {
          if (spec.node) return linked(parent,field,spec.node);
          const condition=ard(parent,field,'UserCodeMultiBlockCondition');
          spec.node=condition;
          movable.add(condition);
          logicalId(condition);
          core(condition,'name','String',spec.nativeName ?? spec.name);
          writeParts(condition,spec.tokens);
          return condition;
        }
        // Expression code is rendered here, then finalizeReferences places
        // shared definitions in SIXX traversal order.
        for (const [io,{name,expression,code,nativeTokens}] of expressionOutputs) {
          const spec=contactVisibility.get(name)?.spec;
          const mode=required(io,'conditionType').textContent;
          const checkVisibility=key=>{
            const contact=contactVisibility.get(key);
            const param=parameterInfo.get(key);
            const requiredSpec=contact?.spec || specs.get(param?.condition);
            const requiredMode=contact ? required(contact.io,'conditionType').textContent : param?.conditionType;
            if (requiredSpec && !guaranteesVisibility(spec,mode,requiredSpec,requiredMode))
              throw new Error('Нативный выход '+name+': выражение использует скрытый контакт или параметр '+key+'.');
          };
          if (nativeTokens) {
            writeNativeTokens(nativeTokens,code,instance,false,name,checkVisibility);
            continue;
          }
          const names=watchedNames();
          const tokens=cppTokens(expression);
          for (const [index,token] of tokens.entries()) {
            if (/^[A-Za-z_]\w*$/.test(token.text) && !['true','false','HIGH','LOW','nullptr'].includes(token.text) &&
                cppNameAccess(tokens,index,key=>names.has(key))!=='member' && !names.has(token.text))
              throw new Error('Нативный выход '+name+': не найдено объявление '+token.text+'.');
          }
          partsFromCode(expression,code,instance,false,{region:'expressions',checkVisibility});
        }
        for (const part of Array.from(owner.getElementsByTagName(XML_TYPE))) {
          const fragment=pendingParts.get(part);
          if (!fragment) continue;
          const {source,common,isolateLocals,verbatim,conditionType,condition,chunks,blockLocals,nativeTokens}=fragment;
          const code=required(part,'codeText');
          const codeName=required(part,'codeName');
          const spec=conditionType==='none'?null:resolveCondition(condition,common,
            'Code Professional: условие недоступно фрагменту: '+condition);
          const checkVisibility=(checkGroupVisibility||contactVisibility.size) ? name=>{
            const contact=contactVisibility.get(name);
            const parameter=parameterInfo.get(name);
            const requiredSpec=contact?.spec || (checkGroupVisibility && specs.get(parameter?.condition));
            if (!requiredSpec) return;
            const requiredMode=contact?required(contact.io,'conditionType').textContent:parameter.conditionType;
            if (guaranteesVisibility(spec,conditionType,requiredSpec,requiredMode)) return;
            const message=`Фрагмент «${codeName.textContent}» может использовать скрытый контакт или параметр «${name}».`;
            const behavior=contact?(required(contact.io,'isInput').getAttribute('sixx.type')==='True'
              ? ' FLProg подставляет пустое значение скрытого входа.' : ' FLProg не объявляет переменную скрытого выхода.') : '';
            if (checkGroupVisibility) throw new Error(message+behavior);
            warnings.add(message+behavior);
          } : undefined;
          if (nativeTokens) {
            writeNativeTokens(nativeTokens,code,instance,common,codeName.textContent,checkVisibility);
          } else if (verbatim) code.appendChild(plain(source));
          else if (chunks) {
            for (const chunk of chunks)
              partsFromCode(chunk.text,code,instance,common,{...chunk,checkVisibility});
          } else {
            const section=required(part,'section').textContent;
            const region=section==='setup'||section==='loop'?'body':'functions';
            partsFromCode(source,code,instance,common,{region,isolateLocals,checkVisibility,blockLocals});
          }
          if (spec) part.insertBefore(writeCondition(part,'condition',spec),codeName);
        }
        if (specs.size) {
          for (const common of [true,false]) {
            const scoped=[...specs.values()].filter(spec=>spec.common===common && spec.owner===owner);
            if (!scoped.length) continue;
            const library=mainScope?'conditionsLibrary':common?'commonConditionsLibrary':'instanceConditionsLibrary';
            const items=required(required(instance,library),'items');
            for (const spec of scoped) writeCondition(items,null,spec);
          }
          for (const [name,spec] of visibility) {
            const param=userParams.get(name);
            param.insertBefore(linked(param,'condition',spec.node),required(param,'conditionIsAvalible'));
          }
        }
        for (const {io,spec} of contactVisibility.values()) {
          io.insertBefore(linked(io,'condition',spec.node),required(io,'conditionType'));
        }
        return [...warnings];
      }
      const physicalPinFilters=new Map();
      const arrayTags=new Map();
      function physicalPin(instance, config) {
        checkInheritedName(config.binding);
        const items=required(required(instance,'instanceParametrsLibrary'),'items');
        const view=required(required(instance,'userDataParametrsView'),'items');
        const output=config.characteristic==='digital-output';
        const { pin, characteristic }=appendPhysicalPin(items,view,config.name,
          {ard,core,logicalId,linked,digitalInput:output?digitalOutput:digitalInput},output);
        if (output) digitalOutput=characteristic; else digitalInput=characteristic;
        if (config.native) {
          if (config.description) {
            required(pin,'description').remove();
            parameterDescription(pin,config.description,config.descriptionFormat || 'string');
          }
          if ((config.conditionType ?? 'none')!=='none') {
            required(pin,'conditionType').textContent=config.conditionType;
            bool(pin,'conditionIsAvalible',true);
          }
        }
        movable.add(characteristic);
        physicalPinFilters.set(pin,characteristic);
        userParams.set(config.binding,pin);
        parameterInfo.set(config.binding,{physicalPin:true,common:false,conditionType:config.conditionType ?? 'none',condition:config.condition,owner});
      }
      function reorderNativeParameters(instance, order) {
        if (!order) return;
        const ownNames=[...parameterInfo].filter(([,info])=>info.owner===owner).map(([name])=>name);
        const expected=new Set(ownNames);
        const complete=names=>Array.isArray(names) && names.length===expected.size &&
          new Set(names).size===expected.size && names.every(name=>expected.has(name));
        const fail=()=>{throw new Error('Code Professional: не подтверждён порядок нативных параметров.');};
        function validView(items) {
          return Array.isArray(items) && items.every(item=>item &&
            (Object.hasOwn(item,'folder') ? typeof item.folder==='string' && typeof item.blockName==='boolean' && validView(item.items) :
              userParams.has(item.name) && typeof item.altName==='string'));
        }
        if (!validView(order.view)) fail();
        if (order.library!==undefined) {
          if (!complete(order.library)) fail();
          const libraries=['commonParametrsLibrary','instanceParametrsLibrary'].map(name=>required(required(instance,name),'items'));
          const parameters=order.library.map(name=>userParams.get(name));
          if (parameters.some(node=>!node || !libraries.includes(node.parentNode)) ||
              libraries.reduce((count,items)=>count+items.children.length,0)!==parameters.length) fail();
          // Reorder the existing objects before rendering native code tags.
          for (const parameter of parameters) parameter.parentNode.appendChild(parameter);
        }
        const view=required(required(instance,'userDataParametrsView'),'items');
        // These editor entries were generated in this new block. Rebuild them
        // using the same parameter objects, including inherited shared ones.
        function writeView(parent,items) {
          for (const item of items) {
            if (Object.hasOwn(item,'folder')) {
              const folder=ard(parent,null,'UserCodeMultiBlockEditorUserDataViewTreeFolder');
              logicalId(folder);
              const contents=core(folder,'items','OrderedCollection');
              if (item.blockName) linked(folder,'name',required(instance,'name'));
              else core(folder,'name','String',item.folder);
              writeView(contents,item.items);
            } else {
              const element=ard(parent,null,'UserCodeMultiBlockEditorUserDataViewTreeElement');
              logicalId(element);
              linked(element,'object',userParams.get(item.name));
              core(element,'altName','String',item.altName);
            }
          }
        }
        view.replaceChildren();
        writeView(view,order.view);
      }
      function specialArray(instance, config) {
        const items=required(required(instance,'instanceParametrsLibrary'),'items');
        const view=required(required(instance,'userDataParametrsView'),'items');
        function arrayFilter(parent,type) {
          dataType(parent,type,null);
          const filter=knownDataTypes.get(TYPE[type]);
          if (!child(filter,'color')) fillArrayFilterColor(filter,type,{core,
            graphics:(parent,name,type,value)=>add(parent,name,type,'Graphics',value)});
        }
        const array=appendSpecialArray(items,view,config.name,config.filter,{ard,core,logicalId,linked,arrayFilter});
        for (const selector of arraySelectors) {
          const key=config.binding+'_'+selector;
          checkInheritedName(key);
          arrayTags.set(key,selector);
          userParams.set(key,array);
          parameterInfo.set(key,{specialArray:true,common:false,conditionType:'none',owner});
        }
      }
      return {parameter,physicalPin,reorderNativeParameters,specialArray,inputOutput,codePart,renderCode,updateDescription,addCommonSymbol,checkInheritedName,validateForeignNames,
        visibleNames:()=>[...watchedNames(),...userMacros.keys()],
        get conditions(){return conditions;},userParams,parameterInfo,commonSymbols,analyzeLocals,
        promoteDeclaration(name,isType) {
          if (isType) {
            userTypes.delete(name);
            commonTypes.add(name);
          } else {
            userVars.delete(name);
            commonValues.add(name);
          }
          addCommonSymbol(name);
        },
        addVar(name){checkInheritedName(name);userVars.add(name);},
        addEnumMembers(name,values){enumMembers.set(name,values);},
        addType(name,record=false){checkInheritedName(name);userTypes.add(name);if(record) recordTypes.add(name);},
        addRecordPath(name){recordTypes.add(name);},
        addMacro(macro){checkInheritedName(macro.name);userMacros.set(macro.name,macro);},
        addFunction(name){checkInheritedName(name);userFunctions.add(name);}};
    }
    function finalizeReferences() {
      // Visibility and common parameters can refer to objects declared later
      // in the initial graph. Place each definition at its first XML use.
      const definitions=[...movable,...knownDataTypes.values(),...comparatorClasses.values(),...logicalOperatorSymbols.values()];
      const byId=new Map(definitions.map(node=>[node.getAttribute(idAttr),node]));
      const seen=new Set();
      function place(node) {
        const ref=node.getAttribute(refAttr);
        const target=byId.get(ref);
        if (target && !seen.has(ref)) {
          const replacement=linked(target.parentNode,target.getAttribute(nameAttr),target);
          target.replaceWith(replacement);
          const name=node.getAttribute(nameAttr);
          if (name===null) target.removeAttribute(nameAttr);
          else target.setAttribute(nameAttr,name);
          node.replaceWith(target);
          node=target;
        }
        const id=node.getAttribute(idAttr);
        if (id!==null) {
          if (seen.has(id)) return;
          seen.add(id);
        }
        for (const child of Array.from(node.children)) if (child.parentNode===node) place(child);
      }
      place(doc.documentElement);
    }
    function updateDescription(instance,description) {
      const info=required(instance,'info');
      textOf(info,'string',description);
      const runs=required(info,'runs');
      const arr=required(runs,'runs');
      for (const c of Array.from(arr.children)) arr.removeChild(c);
      core(arr,null,'SmallInteger',description.length);
    }
    function cloneBlock(prototype) {
      const clone=prototype.cloneNode(true);
      const nodes=[clone,...clone.getElementsByTagName(XML_TYPE)];
      const remapped=new Map();
      for (const node of nodes) {
        const id=node.getAttribute(idAttr);
        if (id!==null) {
          const fresh=refId();
          node.setAttribute(idAttr,fresh);
          remapped.set(id,fresh);
        }
        if (['id','oldId','nodeId'].includes(node.getAttribute(nameAttr)) &&
            node.getAttribute('sixx.type')==='SmallInteger') node.textContent=String(nextLogicalId++);
      }
      for (const node of nodes) {
        const mapped=remapped.get(node.getAttribute(refAttr));
        if (mapped) node.setAttribute(refAttr,mapped);
      }
      return clone;
    }
    return {doc,core,ard,linked,logicalId,createScope,finalizeReferences,cloneBlock};
  }
  function helperDefinitions(state) {
    return Object.entries(state.functions||{}).filter(([name])=>name!=='setup' && name!=='loop');
  }
  // In the absence of a real class implementation, never invent one for an unknown #include.
  function makeHeader(name,functions) {
    const guard=('INO2UBI_'+sanitizeName(name).replace(/-/g,'_')+'_HPP').toUpperCase();
    const signatures=functions.map(([key,f]) => {
      const ret=f.return_type||f.returnType||'void';
      const fn=f.name||key;
      const params=f.parameters||f.params||'';
      if (!safeIdentifier(fn)) throw new Error('Недопустимое имя функции: '+fn);
      return {signature:ret+' '+fn+'('+params+')',body:f.body||''};
    });
    const declarations=signatures.map(f=>'inline '+f.signature+';').join('\n');
    const definitions=signatures.map(f=>'inline '+f.signature+' {\n'+f.body+'\n}').join('\n\n');
    return '#ifndef '+guard+'\n#define '+guard+'\n#include <Arduino.h>\n\n'+declarations+'\n\n'+definitions+'\n\n#endif // '+guard+'\n';
  }
  function externalIncludes(state) {
    return (state.global_includes||[]).filter(x=>/^\s*#include\s*"[^"]+\.hpp?"/.test(x));
  }
  function collectStringParameters(state) {
    const raw=new Set(Object.entries(state.variables||{})
      .filter(([,info])=>info.role==='parameter' &&
        (info.isInsertWithoutBrackets===true || info.nativeLiteralString===true)).map(([name])=>name));
    for (const define of state.defines||[]) {
      if (define.role==='parameter' && define.isInsertWithoutBrackets===true) raw.add(define.name);
    }
    return window.ino2ubiStringParams.collect(state.variables,state.defines).filter(name=>!raw.has(name));
  }
  function emitCommonCode(b,inst,commonCode,defineNames=new Set(),includes='',headerInc='') {
    // The Professional editor runs this common branch once for this block type.
    // Optional API for authored common code. A listed symbol belongs to the
    // multiblock and must be reserved for that declaration throughout the sketch.
    for (const [field,value] of Object.entries(commonCode)) {
      if (!(field==='symbols'?Array.isArray(value):
            ['declare','setup','loop','function'].includes(field) && typeof value==='string')) {
        throw new Error('Code Professional: неподдерживаемое поле общего кода: '+field);
      }
    }
    const commonDeclarations=[commonCode.declare,commonCode.function].filter(Boolean).join('\n');
    const maskedDeclarations=typeof maskNonCode==='function'?maskNonCode(commonDeclarations):commonDeclarations;
    for (const symbol of commonCode.symbols || []) {
      if (typeof symbol!=='string' || !safeIdentifier(symbol) || defineNames.has(symbol) ||
          !new RegExp('\\b'+symbol+'\\b').test(maskedDeclarations)) {
        throw atSetting(new Error('Code Professional: общее имя должно присутствовать в общем объявлении или функции: '+symbol),
          'FLPROG-COMMON-SYMBOL', { kind:'common', section:'symbols' }, 'Объявите имя в Declare или Functions либо удалите его из списка общих имён.');
      }
      b.addCommonSymbol(symbol);
    }
    b.codePart(inst,'declare','start','Библиотеки',[includes,headerInc].filter(Boolean).join('\n\n'),{common:true,verbatim:true});
    b.codePart(inst,'declare','stop','Общие объявления',commonCode.declare,{common:true,diagnosticTarget:{kind:'common',section:'declare'}});
    b.codePart(inst,'setup','start','Общая инициализация',commonCode.setup,{common:true,diagnosticTarget:{kind:'common',section:'setup'}});
    b.codePart(inst,'loop','start','Общий цикл',commonCode.loop,{common:true,diagnosticTarget:{kind:'common',section:'loop'}});
    b.codePart(inst,'function','neitral','Общие функции',commonCode.function,{common:true,diagnosticTarget:{kind:'common',section:'function'}});
  }
  const commonIntegralType=/^(?:bool|signed|unsigned|(?:(?:signed|unsigned) )?(?:char|int|short(?: int)?|long(?: long)?(?: int)?))$/;
  const commonArithmeticType=type=>commonIntegralType.test(type)||/^(?:float|double|long double)$/.test(type);
  const cppName=/^[A-Za-z_]\w*$/;
  const integralLiteral=/^(?:true|false|[+-]?(?:0[xX][0-9a-fA-F]+|0[bB][01]+|\d+)(?:[uU](?:ll|LL|[lL])?|(?:ll|LL|[lL])[uU]?)?|'(?:[^'\\\r\n]|\\[^\r\n])')$/;

  function automaticCommonDeclarations(options,declarations,helpers,macros,variables,singleBlockPackage) {
    const fragments=Array.isArray(options.codeParts)?options.codeParts:[];
    const promoted=new Map(), warnings=[];
    const result=()=>({items:[...promoted.values()],warnings});
    function skip(reason) {
      if (fragments.length) warnings.push('Общий код: автоматический перенос не выполнен. '+reason);
      return result();
    }
    if (options.allowMultipleInstances!==true || options.autoCommonCode===false) return result();
    if (!singleBlockPackage) return skip('Для пакета требуется подтверждение области общих имён каждого блока.');
    if (!options.source || !options.state?.declaration_order?.length)
      return skip('Для проверки порядка нужны позиции объявлений из разбора скетча.');
    if (options.additionalHeader || Object.keys(options.commonCode||{}).length)
      return skip('Задан общий код вручную или используется дополнительный заголовок.');

    const candidates=new Map();
    const macroNames=new Set(macros.map(entry=>entry.macro.name));
    const delimiters=new Map([['(',')'],['[',']'],['{','}']]);
    function balanced(tokens) {
      const stack=[];
      for (const {text} of tokens) {
        if (delimiters.has(text)) stack.push(delimiters.get(text));
        else if ((text===')'||text===']'||text==='}') && stack.pop()!==text) return false;
      }
      return !stack.length;
    }
    if (['if','while','switch','static_cast'].some(name=>macroNames.has(name)) ||
        macros.some(entry=>!balanced(cppTokens(entry.macro.value)))) return skip('Не удалось проверить раскрытие макросов.');
    const directiveFragment=fragments.find(part=>typeof part?.source==='string' && part.source.includes('#') && cppDirectives(part.source).length);
    if (directiveFragment) return skip(`Фрагмент «${directiveFragment.name}» содержит директивы препроцессора.`);
    for (const entry of declarations) {
      const alias=entry.kind==='extra'?cppTypeAlias(entry.text):null;
      const name=alias?.name||entry.name;
      if (!name || !Number.isFinite(entry.position)) continue;
      if (macroNames.size && cppTokens(entry.text).some(token=>macroNames.has(token.text))) continue;
      const variable=variables[name];
      const value=(alias?.type||String(variable?.default??'')).trim().replace(/\s+/g,' ');
      const independent=alias?commonArithmeticType(value)||value==='void':integralLiteral.test(value);
      if (!alias && !(variable?.role==='variable' && variable.qualifiers==='const' && commonIntegralType.test(variable.type)))
        continue;
      if (!independent && !cppName.test(value)) continue;
      candidates.set(name,{name,entry,isType:Boolean(alias),dependency:independent?null:value,reason:null,used:false});
    }
    if (!candidates.size) return result();
    const firstUse=new Map();
    for (const token of cppTokens(options.source))
      if (candidates.has(token.text) && !firstUse.has(token.text)) firstUse.set(token.text,token.pos);
    for (const [name,candidate] of candidates) {
      if (firstUse.get(name)>=candidate.entry.position) continue;
      if (fragments.length && firstUse.has(name))
        warnings.push(`Общий код: «${name}» остаётся у экземпляра, имя встречается до исходного объявления.`);
      candidates.delete(name);
    }
    if (!candidates.size) return result();

    function inspect(text,entry,position=entry?.position,fragment) {
      if (!text) return;
      const tokens=cppTokens(text);
      if (!tokens.some(token=>candidates.has(token.text))) return;
      const alias=entry?.kind==='extra'?cppTypeAlias(text):null;
      const declarationName=alias?.name||entry?.name;
      const nameIndex=alias && tokens[0]?.text==='typedef'
        ? tokens.length-2 : tokens.findIndex(t=>t.text===declarationName);
      const valueCopy=entry?.name && commonArithmeticType(variables[entry.name]?.type) &&
        tokens.length===nameIndex+4 && tokens[nameIndex+1]?.text==='=' && tokens[tokens.length-1]?.text===';';
      const directives=text.includes('#')?cppDirectives(text):[];
      const complete=balanced(tokens);
      let depth=0, directiveIndex=0;
      for (let i=0;i<tokens.length;i++) {
        const {text:key,pos}=tokens[i];
        const candidate=candidates.get(key);
        if (candidate && !(candidate.entry===entry && i===nameIndex)) {
          while (directives[directiveIndex]?.end<=pos) directiveIndex++;
          const inDirective=directives[directiveIndex]?.position<=pos;
          const before=tokens[i-1]?.text;
          const after=tokens[i+1]?.text;
          // A scalar copy and the controlling expression of a built-in statement read only
          // the value. Passing the object itself to any call could bind a reference.
          let valueOnly=valueCopy && i===nameIndex+2;
          if (complete && !inDirective && depth===1 && before==='(' && after===')') {
            const head=tokens[i-2]?.text;
            const controlBoundary=tokens[i-3]?.text;
            valueOnly ||= /^(?:if|while|switch)$/.test(head||'') &&
              (controlBoundary===undefined || ['{','}',';',':','else'].includes(controlBoundary));
            if (head==='>') {
              let open=i-3;
              while (open>=0 && cppName.test(tokens[open].text)) open--;
              const target=tokens.slice(open+1,i-2).map(t=>t.text).join(' ');
              valueOnly ||= tokens[open]?.text==='<' && tokens[open-1]?.text==='static_cast' &&
                (!tokens[open-2] || ['=',';','{','}','return'].includes(tokens[open-2].text)) &&
                commonArithmeticType(target);
            }
          }
          // Only type positions in known declarations qualify. Uses in arbitrary fragments
          // (including arguments to macros) are intentionally left in the instance region.
          const typeOnly=(alias && i!==nameIndex && (tokens[0]?.text==='typedef' || i>nameIndex+1)) ||
            (entry?.kind==='extra' && !alias && i===0 && cppName.test(after||'') &&
              /^(?:=|;|\{|\[)$/.test(tokens[i+2]?.text||''));
          candidate.used=true;
          if (!complete || inDirective || position<candidate.entry.position || !(candidate.isType?typeOnly:valueOnly)) {
            const reason=position<candidate.entry.position?'обращение до исходного объявления':
              candidate.isType?'не удалось подтвердить использование только в позиции типа':'не удалось подтвердить чтение только по значению';
            candidate.reason ||= fragment?`фрагмент «${fragment.name}», ${reason}`:reason;
          }
        }
        if (key==='(') depth++;
        if (key===')') depth--;
      }
    }
    for (const entry of declarations) inspect(entry.text,entry);
    for (const macro of macros) inspect(macro.text);
    for (const [,fn] of helpers) {
      inspect(fn.return_type||fn.returnType,null,fn.start);
      inspect(fn.parameters||fn.params,null,fn.start);
      inspect(fn.body,null,fn.start);
    }
    inspect(options.setupCode);
    inspect(options.loopCode);
    // FLProg selects fragments by settings of the target instance. Inspect every potential
    // use because the declaration itself would be shared independently of those settings.
    for (const fragment of fragments) if (typeof fragment?.source==='string') {
      const beforeDeclarations=fragment.section==='declare' && fragment.position==='start';
      inspect(fragment.source,null,beforeDeclarations?-Infinity:Infinity,fragment);
    }

    for (const candidate of candidates.values()) {
      const dependency=promoted.get(candidate.dependency);
      if (!candidate.used) continue;
      const reason=candidate.reason || (candidate.dependency && (!dependency || dependency.isType!==candidate.isType)
        ? `зависит от «${candidate.dependency}» без подтверждённого общего объявления` : null);
      if (!reason)
        promoted.set(candidate.name,candidate);
      else if (fragments.length) warnings.push(`Общий код: «${candidate.name}» остаётся у экземпляра, ${reason}.`);
    }
    return result();
  }
  function configureCodeParts(b,inst,options,allowMultiple=false,mainScope=false) {
    const {conditions=[],codeParts=[]}=options;
    if (!Array.isArray(conditions) || !Array.isArray(codeParts))
      throw new Error('Code Professional: conditions и codeParts должны быть массивами.');
    for (const fragment of codeParts) {
      const {scope=mainScope?'common':'instance',section,position=section==='function'?'neitral':'stop',
        name,source,conditionType='none',condition,blockLocals}=fragment || {};
      const common=scope==='common';
      if (options.nativeContainerLayout) {
        if (!Array.isArray(fragment.nativeTokens) || !codePartPositions(scope,section).includes(position) ||
            !validConditionBinding(conditionType,condition) || typeof fragment.nativeName!=='string' ||
            (fragment.nativePosition!==position && !(section==='function' && ['start','stop'].includes(fragment.nativePosition))))
          throw new Error('Некорректный нативный фрагмент контейнера.');
        b.codePart(inst,section,fragment.nativePosition,fragment.nativeName,source,{common,conditionType,condition,
          // The verified native token stream supplies ownership directly.
          // A plain identifier such as byte can be a C++ type even if a
          // sibling contact happens to have that name.
          nativeTokens:fragment.nativeTokens,verbatim:true,nativeHiddenInclude:fragment.nativeHiddenInclude===true});
        continue;
      }
      if (!['common','instance'].includes(scope) || (mainScope && !common) ||
          !codePartPositions(scope,section).includes(position) || typeof name!=='string' || !name.trim() || typeof source!=='string' || !source.trim() ||
          !validConditionBinding(conditionType,condition)) {
        throw atSetting(new Error('Code Professional: неверный фрагмент условной генерации: '+name),
          'FLPROG-GENERATION-FRAGMENT', { kind:'fragment', name }, 'Проверьте имя, секцию, позицию, код и условие вставки.');
      }
      const isolateLocals=!common && (section==='setup' || section==='loop') && allowMultiple;
      b.codePart(inst,section,position,name,source,{common,isolateLocals,conditionType,condition,blockLocals,
        diagnosticTarget:{kind:'fragment',name,section}});
    }
    return b.renderCode(inst,conditions,Boolean(options.state?.nativeGenerationProjection || options.state?.visibilityGroups?.length || conditions.some(condition=>condition.fromIno)));
  }
  function emitNativeArrayParts(b,inst,plan,common) {
    for (const fragment of plan.fragments.filter(part=>part.common===common)) {
      if (!codePartPositions(common?'common':'instance',fragment.section).includes(fragment.position) ||
          !validConditionBinding(fragment.conditionType,fragment.condition) || typeof fragment.name!=='string' || !fragment.name.trim() ||
          !Array.isArray(fragment.tokens) || fragment.tokens.some(token=>!token ||
            (typeof token.text==='string' ? Object.keys(token).some(key=>!['text','isComment','isTextConstant'].includes(key)) :
              !['instance-uuid','contact','parameter'].includes(token.kind) || common ||
              token.kind!=='instance-uuid' && !Object.hasOwn(plan.variables,token.name))))
        throw new Error('Параметрические массивы: повреждён условный фрагмент.');
      b.codePart(inst,fragment.section,fragment.position,fragment.name,
        fragment.tokens.map(token=>token.text ?? token.name ?? 'UUID').join(''),
        {common,conditionType:fragment.conditionType,condition:fragment.condition,nativeTokens:fragment.tokens});
    }
  }
  // The parser supplies complete top-level statements and lexical bindings. Only
  // statements which actually reference annotated contacts require projection.
  function projectAnnotatedAssignments(source, section, options, locals) {
    const conditions=options.conditions ?? options.state?.conditions ?? [];
    if (!Array.isArray(conditions) || !conditions.some(condition=>condition?.fromIno)) return [];
    const state=options.state;
    const variables=state.variables;
    const bindings=new Map([...Object.entries(variables),...(state.defines || []).map(info=>[info.name,info])]);
    const annotated=new Set(conditions.filter(condition=>condition.fromIno).map(condition=>condition.name));
    const tokens=cppTokens(source);
    const references=tokens.filter(({text,pos},index)=>{
      const access=cppNameAccess(tokens,index,locals.isValueName);
      return annotated.has(bindings.get(text)?.condition) && access!=='member' &&
        (access!=='plain' || !locals.binding(text,pos));
    });
    if (!references.length) return [];
    if (section==='loop' && options.enableInput)
      throw new Error('visible: автоматическое разбиение loop недоступно с EN. Используйте явные условные фрагменты.');

    // A skipped unguarded output assignment must not skip any user side effect.
    // A fixed array element is safe only with a proven constant, in-range index.
    const scalar=info=>info && RECOGNIZED.has(info.type) && info.type!=='String' &&
      !info.volatile && !/\bvolatile\b/.test(info.qualifiers || '');
    const arrayExtents=new Map();
    for (const raw of state.static_declarations || []) {
      const declaration=maskComments(typeof raw==='string'?raw:(raw.code||raw.text||'')).trim();
      const primitive=PRIMITIVE_TYPE_REGEX.exec(declaration.replace(/^(?:(?:static|const)\s+)+/,''));
      const array=primitive && /^([A-Za-z_]\w*)\s*\[\s*(\w+)\s*\]\s*(?:=|;)/.exec(primitive[2]);
      if (!array || !scalar({type:primitive[1].replace(/\s+/g,' ')})) continue;
      const extent=/^\d+$/.test(array[2])?array[2]:(state.defines || []).find(info=>info.name===array[2] && info.role!=='parameter')?.value;
      if (/^[1-9]\d*$/.test(String(extent))) arrayExtents.set(array[1],BigInt(extent));
    }
    const operand='!?\\s*[A-Za-z_]\\w*(?:\\s*\\[\\s*(?:0|[1-9]\\d*)\\s*\\])?|[+-]?\\d+';
    const simpleAssignment=new RegExp('^\\s*([A-Za-z_]\\w*)\\s*=\\s*('+operand+')(?:\\s*(==|!=|&&|\\|\\|)\\s*('+operand+'))?\\s*;$');
    const directives=cppDirectives(source);
    const pieces=[];
    for (const [statementIndex,{start,end,hasElse}] of locals.topLevelStatements.entries()) {
      const used=references.filter(token=>start<=token.pos && token.pos<end);
      if (!used.length) continue;
      const original=source.slice(start,end);
      const statement=maskComments(original);
      const fail=()=>{throw new Error('visible: безопасное разбиение '+section+' невозможно, строка '+
        (source.slice(0,start).split('\n').length)+', «'+[...new Set(used.map(token=>token.text))].join(', ')+'»: '+
        statement.trim().split('\n')[0].slice(0,180)+'. Используйте условный фрагмент.');};
      const previous=locals.topLevelStatements[statementIndex-1];
      if (directives.some(d=>d.position<end && d.end>start) ||
          (previous && source.slice(previous.start,previous.end).endsWith(':'))) fail();
      const guard=/^if\s*\(\s*([A-Za-z_]\w*)\s*(>=|<=|==|!=|>)\s*([+-]?\d+|true|false)\s*\)/.exec(statement);
      const guardName=guard && start+statement.indexOf(guard[1],statement.indexOf('(')+1);
      const guardCondition=guard && !locals.binding(guard[1],guardName) && conditions.find(condition=>
        condition.fromIno && condition.parts.length===1 && condition.parts[0].parameter===guard[1] &&
        condition.parts[0].operator===guard[2] && String(condition.parts[0].value)===guard[3] && !condition.parts[0].not);
      if (guardCondition) {
        const labels=new Set(locals.labels.filter(label=>start<=label.pos && label.pos<end).map(label=>label.name));
        if (labels.size && tokens.some((token,index)=>token.text==='goto' &&
            (token.pos<start || token.pos>=end) && labels.has(tokens[index+1]?.text))) fail();
        // An else arm would need its own condition. An unbraced non-assignment
        // retains the implicit scope of the original controlled statement.
        if (hasElse!==false) fail();
        const body=statement.slice(guard[0].length);
        const wrapBody=cppTokens(body)[0]?.text!=='{' && !simpleAssignment.test(body);
        pieces.push({start,end,bodyStart:start+guard[0].length,wrapBody,
          condition:guardCondition.name,conditionType:'true'});
        continue;
      }
      const match=simpleAssignment.exec(statement);
      if (!match) fail();
      const output=variables[match[1]];
      if (!output || output.role!=='output' || !annotated.has(output.condition) || locals.binding(match[1],start))
        throw new Error('visible: присваивание '+match[1]+' читает скрытый контакт или параметр без условия.');
      if (!scalar(output)) fail();
      for (const value of [match[2],match[4]].filter(Boolean)) {
        const read=/^!?\s*([A-Za-z_]\w*)(?:\s*\[\s*(\d+)\s*\])?$/.exec(value);
        if (!read || (read[2]===undefined && ['true','false'].includes(read[1]))) continue;
        const name=read[1], index=read[2];
        const offset=start+statement.indexOf(value)+value.indexOf(name);
        const local=locals.binding(name,offset);
        if (index!==undefined) {
          if (local || !arrayExtents.has(name) || BigInt(index)>=arrayExtents.get(name)) fail();
        } else if (!scalar(local?local.scalar:bindings.get(name))) fail();
      }
      pieces.push({start,end,bodyStart:start,condition:output.condition,conditionType:output.conditionType});
    }
    return pieces;
  }

  function configureBlock(b,inst,options,inheritedParameters={},singleBlockPackage=true) {
    options=expandVisibilityGroups(options);
    const annotatedConditions=options.conditions ?? options.state?.conditions;
    if (Array.isArray(annotatedConditions) && annotatedConditions.some(condition=>condition?.fromIno))
      options={...options,conditions:annotatedConditions,codeParts:options.codeParts ?? options.state?.codeParts};
    const state=options.state || {};
    if (state.nativeOutputBindings?.length && options.conditions===undefined) options={...options,conditions:state.conditions};
    const parameterState={...state,variables:{...inheritedParameters,...state.variables}};
    if (Object.values(inheritedParameters).some(info=>info.nativeLiteralString===true))
      throw new Error('Code Professional: нативная строковая подстановка общего параметра требует сохранённого контейнера.');
    // FIX14: FLProg parameter tags can expand to string literals, not String objects.
    const stringParams=collectStringParameters(parameterState);
    const numericParams=window.ino2ubiStringParams.collectNumeric(parameterState.variables,state.defines);
    const source=String(options.source||'');
    const literalNames=variables=>Object.entries(variables || {}).filter(([,info])=>info.nativeLiteralString===true).map(([name])=>name).sort();
    if (state.nativeGenerationProjection || literalNames(state.variables).length || source.includes('INO2UBI_GENERATION_REQUIRED') || source.includes('INO2UBI_GENERATION_V1')) {
      const fresh = root.parseArduinoCode(source);
      if (Boolean(state.nativeGenerationProjection)!==Boolean(fresh.nativeGenerationProjection))
        throw new Error('INO: изменены метаданные генерации, повторите разбор');
      const literals=literalNames(fresh.variables);
      if (JSON.stringify(literals)!==JSON.stringify(literalNames(state.variables)) || literals.some(name=>
        state.variables[name].role!=='parameter' || state.variables[name].type!=='String' || state.variables[name].isInsertWithoutBrackets!==false))
        throw new Error('INO: изменена нативная строковая подстановка, повторите разбор');
      if (fresh.nativeGenerationProjection && (fresh.conditions.some(condition=>
          !(options.conditions || state.conditions || []).some(current=>current.name===condition.name)) ||
          fresh.codeParts.some(part=>!(options.codeParts || state.codeParts || []).some(current=>
            current.name===part.name && current.section===part.section && current.position===part.position && current.scope===part.scope))))
        throw new Error('INO: отсутствуют фрагменты или определения условий генерации');
      if (fresh.nativeGenerationProjection && JSON.stringify(state.codeParts || [])===JSON.stringify(fresh.codeParts || []) &&
          root.ino2ubiReverseProject.reconstructionIssues(source).length)
        throw new Error('INO: условная реконструкция неполная');
    }
    const outputBindings=state.nativeOutputBindings || [];
    const arrayPlan=state.nativeArrayPlan;
    const nativeSource=outputBindings.length || arrayPlan || source.includes('INO2UBI_NATIVE_OUTPUTS_V1') || source.includes('INO2UBI_FULL_OUTPUT') || source.includes('FLProg: выражение при чтении') || source.includes('// FLProg: выход ');
    const freshNative=nativeSource ? root.parseArduinoCode(source) : undefined;
    if (nativeSource) {
      const errors=root.ino2ubiReverseProject.portableOutputErrors({...state,conditions:options.conditions ?? state.conditions},freshNative,source);
      if (errors.length) throw new Error(errors.join('\n'));
    }
    if (arrayPlan || freshNative?.nativeArrayPlan) {
      if (!arrayPlan || JSON.stringify(arrayPlan)!==JSON.stringify(freshNative.nativeArrayPlan) || !singleBlockPackage || !options.nativeArrayPackage || options.enableInput ||
          options.embeddedLibraries?.length || options.additionalHeader || state.codeParts?.length ||
          JSON.stringify(options.conditions ?? state.conditions)!==JSON.stringify(arrayPlan.conditions) ||
          Object.keys(state.variables).filter(name=>state.variables[name].role!=='variable').length!==Object.keys(arrayPlan.variables).length)
        throw new Error('Параметрические массивы: изменён состав нативной проекции. Повторите реконструкцию по условиям.');
      for (const [name,info] of Object.entries(arrayPlan.variables)) {
        const actual=state.variables[name];
        if (!actual || Object.keys(info).some(field=>field!=='default' && JSON.stringify(actual[field])!==JSON.stringify(info[field])))
          throw new Error('Параметрические массивы: изменены настройки '+name+'.');
      }
      const globals=variables=>Object.fromEntries(Object.entries(variables).filter(([,info])=>info.role==='variable'));
      if (JSON.stringify(globals(state.variables))!==JSON.stringify(globals(freshNative.variables)) ||
          ['functions','defines','extra_declarations','static_declarations'].some(field=>JSON.stringify(state[field])!==JSON.stringify(freshNative[field])) ||
          Object.values(options.commonCode || state.commonCode || {}).some(Boolean) || state.physicalPins?.length || state.specialArrays?.length)
        throw new Error('Параметрические массивы: правки C++ не сопоставлены с нативными фрагментами.');
      if (arrayPlan.extents.some(name=>root.ino2ubiReverseProject.nativeArrayExtent(state,name)===null))
        throw new Error('Параметрические массивы: недопустимый размер из параметра.');
      if (arrayPlan.templateParameters?.some(name=>!root.ino2ubiReverseProject.nativeConstantParameter(state,name)))
        throw new Error('Константные аргументы шаблона: недопустимое значение параметра. Выберите корректную исходную конфигурацию.');
      const issue=root.ino2ubiConversionSafety?.professionalSource(source,state)[0];
      if (issue) throw new Error(issue.message);
    }
    const outputExpressions=new Map(outputBindings.map(binding=>[binding.name,binding.expression]));
    function analyzeSketchBody(body,key,protectedNames) {
      try {
        return b.analyzeLocals(body,protectedNames);
      } catch (error) {
        if (error.cppScopeOffset==null || !source) throw error;
        const entries={};
        const helpers=parseFunctions(source,entries);
        const fn=key==='setup' || key==='loop'?entries[key]:helpers[key];
        if (!fn || fn.body!==body) throw error;
        const raw=source.slice(fn.bodyOpen+1,fn.end-1);
        const offset=fn.bodyOpen+1+(raw.length-raw.trimStart().length)+error.cppScopeOffset;
        const line=source.slice(0,offset).split('\n').length;
        error.message=error.message.replace(/строка фрагмента \d+/, 'строка скетча '+line);
        error.diagnosticTarget={source,offset};
        throw error;
      }
    }
    const sourceDirectives=source.includes('#')?cppDirectives(source):[];
    const name=String(options.name||'Custom Block').trim();
    const description=String(options.description||'').trim();
    textOf(inst,'name',name);
    textOf(inst,'label',String(options.label??name).slice(0,32));
    // FLProg's native restriction is stored on the block instance, not in mainParametrs.
    // Checked UI = reusable; unchecked UI = exactly one occurrence per FLProg project.
    const reuseFlag=required(inst,'isUseItOnce');
    reuseFlag.setAttribute('sixx.type', options.allowMultipleInstances === true ? 'False' : 'True');
    b.updateDescription(inst,description);
    const variables=Object.assign({},state.variables||{});
    if (options.enableInput) {
      if (variables.En && variables.En.role!=='input') throw new Error('En уже используется как переменная или параметр.');
      if (!variables.En) variables.En={role:'input',type:'boolean',alias:'En'};
    }
    for (const [n,v] of Object.entries(variables)) {
      if (v.role==='variable') b.addVar(n);
      if (['input','output'].includes(v.role)) {
        const nativeOutput=options.nativeContainerOutputs?.[n];
        b.inputOutput(inst,n,v,nativeOutput?.expression ?? outputExpressions.get(n),nativeOutput?.nativeTokens ?? arrayPlan?.outputTokens?.[n],
          options.nativeContainerLayout ? v.nativeName : undefined, options.nativeContainerLayout ? v.nativeStoredOutputCode : undefined);
      }
      if (v.role==='parameter') b.parameter(inst,n,v);
    }
    if (arrayPlan) {
      emitNativeArrayParts(b,inst,arrayPlan,false);
      const visibilityWarnings=b.renderCode(inst,arrayPlan.conditions,false);
      const libraryAudit=window.ino2ubiLibraryAudit?.analyze(state.global_includes || [], {targetProfile:options.targetProfile}) ||
        {includes:[],groups:{},warnings:[]};
      return {hpp:false,headerName:null,dependencies:[...new Set(externalIncludes(state).map(line=>line.match(/"([^"]+)"/)[1]))],
        libraryGroups:libraryAudit.groups,libraryAudit:libraryAudit.includes,warnings:[...libraryAudit.warnings,...visibilityWarnings],filename:sanitizeName(name)};
    }
    if (options.nativeContainerLayout) {
      for (const pin of validatePhysicalPins(state.physicalPins)) b.physicalPin(inst,pin);
      b.reorderNativeParameters(inst,options.nativeParameterOrder);
      const visibilityWarnings=configureCodeParts(b,inst,options,false);
      return {hpp:'',headerName:null,dependencies:[],libraryGroups:{flprog:[],rt_hw:[],other:[]},
        libraryAudit:[],warnings:visibilityWarnings,filename:sanitizeName(name)};
    }
    const pins=validatePhysicalPins(state.physicalPins);
    const arrays=validateSpecialArrays(state.specialArrays);
    if (pins.length || arrays.length) {
      const owned=new Set([...Object.keys(variables),...Object.keys(inheritedParameters),...(state.defines||[]).map(def=>def.name),
        ...Object.entries(state.functions||{}).map(([key,fn])=>fn.name||key),
        ...[...(state.extra_declarations||[]),...(state.static_declarations||[])].flatMap(raw=>
          cppTokens(typeof raw==='string'?raw:(raw.code||raw.text||'')).map(token=>token.text))]);
      for (const pin of pins) {
        if (owned.has(pin.binding)) throw new Error('Ключ физического пина уже объявлен в C++: '+pin.binding);
        b.physicalPin(inst,pin);
      }
      for (const array of arrays) {
        const collision=[array.binding,...arraySelectors.map(selector=>array.binding+'_'+selector)].find(key=>owned.has(key));
        if (collision) throw new Error('Ключ специального массива уже объявлен в C++: '+collision);
        b.specialArray(inst,array);
      }
    }
    const defines=(state.defines||[]).map(d=>d.role==='parameter'?{...d,type:d.type||'String',default:d.value}:d);
    // FIX30: a #define and a declared C++ variable with the same identifier
    // cannot silently be interpreted as two different FLProg sources.
    // Reject collisions before writing any .ubi XML.
    const defineNames = new Set();
    const macroSources=new Map(sourceDirectives.filter(d=>d.kind==='define'&&!d.depth)
      .map(d=>[cppMacroDefinition(d.raw)?.name,d]));
    const macroDeclarations=[];
    const editedMacros=[];
    for (const d of defines) {
      if (!safeIdentifier(d.name || '')) throw new Error('Недопустимое имя #define: ' + String(d.name));
      b.checkInheritedName(d.name);
      if (defineNames.has(d.name)) throw new Error('Повторное объявление #define: ' + d.name);
      defineNames.add(d.name);
      if (Object.prototype.hasOwnProperty.call(variables, d.name))
        throw new Error('Конфликт имени ' + d.name + ': одновременно переменная и #define. Устраните конфликт в исходном Arduino-коде.');
      if (d.role!=='parameter') {
        const original=macroSources.get(d.name);
        const functionLike=original && cppMacroDefinition(original.raw).parameters;
        const text=d.raw ? (original?.raw||d.raw) :
          ('#define '+d.name+(functionLike?'':' ')+(d.value||''));
        const macro=cppMacroDefinition(text);
        if (!macro || macro.name!==d.name || /\r?\n/.test(text))
          throw new Error('Code Professional [CPP-MACRO-SCOPE]: неверное определение '+d.name);
        if (original && !d.raw) editedMacros.push({original,text});
        b.addMacro(macro);
        macroDeclarations.push({text,position:original?.position??d.position??-1,macro,chunks:[{text,macro}]});
      }
    }
    if (source && window.ino2ubiConversionSafety) {
      let effectiveSource=source;
      for (const {original,text} of editedMacros.sort((a,b)=>b.original.position-a.original.position))
        effectiveSource=effectiveSource.slice(0,original.position)+text+effectiveSource.slice(original.end);
      const fresh=editedMacros.length || state.global_declarations_raw===undefined
        ? parseArduinoCode(effectiveSource) : state;
      const issue=window.ino2ubiConversionSafety.professionalSource(effectiveSource,
        {...fresh,codeParts:options.codeParts??fresh.codeParts,defines:state.defines===undefined?fresh.defines:defines})[0];
      if (issue) throw new Error(issue.message);
      for (const entry of macroDeclarations) entry.macro.allowGlobalReplacement=true;
    }
    for (const p of defines) if (p.role==='parameter') b.parameter(inst,p.name,p);
    // Keep ordinary helper functions inside UBI: a separate header is NOT required.
    const helpers=helperDefinitions(state);
    const aliases=new Map();
    const helperNames=new Set(helpers.map(([key,fn])=>fn.name||key));
    for (const decl of state.extra_declarations||[]) {
      const text=typeof decl==='string'?decl:(decl.code||decl.text||'');
      const alias=cppTypeAlias(text);
      if (!alias) continue;
      if (aliases.has(alias.name) || defineNames.has(alias.name) || helperNames.has(alias.name) ||
          Object.prototype.hasOwnProperty.call(variables,alias.name))
        throw new Error('Code Professional [NAME-COLLISION]: конфликт псевдонима типа '+alias.name);
      aliases.set(alias.name,alias.type);
      b.addType(alias.name,true);
    }
    // Register all helper names before emitting any section so calls in setup,
    // loop and other helpers use the same per-instance FLProg UUID.
    // C++ overloads share the same suffixed name, retaining overload resolution.
    for (const [key, fn] of helpers) {
      const helperName=fn.name||key;
      if (!safeIdentifier(helperName))
        throw new Error('Недопустимое имя вспомогательной функции: '+helperName);
      if (variables[helperName] || defines.some(d=>d.name===helperName))
        throw new Error('Имя функции конфликтует с переменной или параметром: '+helperName);
      b.addFunction(helperName);
    }
    // FIX39: constructor-initialized library objects are parsed as
    // extra_declarations, not scalar state.variables. They must nevertheless
    // receive FLProg's per-instance UUID in BOTH their declaration and uses.
    // Only accept a straightforward global `Type name(args);` declaration;
    // never guess inside templates, function prototypes, or arbitrary C++.
    // A-02: returns ALL object names of one declaration. Supported shapes:
    //   Type a(args);   Type a{args};   Type a = expr;   Type a;
    //   and comma lists of those (Type a(1), b(2);). The managed-type analysis
    //   separately proves struct arrays. Other arrays, pointers and references
    //   are left to the compatibility diagnostics.
    function constructorObjectNames(declaration) {
      const managedObject=managed.objects.get(declaration);
      if (managedObject) return [managedObject.name];
      const line=String(declaration||'').trim();
      const peripheral = options.targetProfile === 'stm32f103-arduino-3.0.0' && options.allowMultipleInstances !== true && window.ino2ubiStm32Resources?.peripheralPointer(line);
      if (peripheral) return [peripheral.name];
      const match=line.match(/^([A-Za-z_]\w*(?:::[A-Za-z_]\w*)*)\s+([\s\S]+);$/);
      if (!match) return [];
      const type=match[1];
      if (classTypes.has(type)) {
        const object=cppClassObject(line,type);
        return object ? [object] : [];
      }
      // String is a C++ class with real constructors, although it is also a
      // supported FLProg scalar type; keep it. Other primitives are excluded.
      if ((RECOGNIZED.has(type) && type !== 'String') ||
          /^(?:void|auto|size_t|const|unsigned|signed|static|extern|typedef|using|struct|class|enum|union|template|return|volatile)$/.test(type)) return [];
      const parts=splitFunctionParameters(match[2]);
      const names=[];
      for (const part of parts) {
        const pm=part.trim().match(/^([A-Za-z_]\w*)\s*(?:(\(([\s\S]*)\))|(\{[\s\S]*\})|(=[\s\S]*))?$/);
        if (!pm) return [];
        // `Type foo();` is a function prototype, not an object.
        if (pm[2] && (!pm[3].trim() || splitFunctionParameters(pm[3]).every(arg=>
          /^(?:(?:const|volatile)\s+)*(?:bool|char|byte|short|int|long|float|double|unsigned|signed|void)\b/.test(arg) ||
          aliases.has(arg.trim())))) return [];
        names.push(pm[1]);
      }
      // A prototype of a helper function must never be tagged as an object.
      if (names.length===1 && helpers.some(([key,f])=>(f.name||key)===names[0])) return [];
      return names;
    }
    const constructorObjects=new Set();
    const structTypes=new Set(aliases.keys());
    const managed=cppManagedDeclarations(state);
    const declaredRecords=managed.records;
    if (options.allowMultipleInstances===true&&[...declaredRecords.values()].some(record=>record.bleBase))
      throw new Error('Code Professional [BLE-SINGLE-INSTANCE]: стек BLE и callbacks требуют режима «один экземпляр».');
    const classTypes=new Set();
    function registerNestedPaths(name,record) {
      for (const [child,type] of record.nested||[]) {
        const path=name+'::'+child;
        b.addRecordPath(path);
        registerNestedPaths(path,type);
      }
    }
    for (const record of declaredRecords.values()) {
      for (const symbol of [record.name,record.object,...(record.values&&!record.scoped?record.values:[])].filter(Boolean)) {
        if (structTypes.has(symbol) || constructorObjects.has(symbol) || aliases.has(symbol) ||
            defineNames.has(symbol) || helperNames.has(symbol) || Object.prototype.hasOwnProperty.call(variables,symbol))
          throw new Error('Code Professional [NAME-COLLISION]: конфликт имени структуры '+symbol);
      }
      if ([...(record.values||record.fields)].some(field=>defineNames.has(field)))
        throw new Error('Code Professional: поле структуры конфликтует с макросом.');
      structTypes.add(record.name); b.addType(record.name,true);
      if (record.methods) classTypes.add(record.name);
      if (record.object) { constructorObjects.add(record.object); b.addVar(record.object); }
      if(record.values&&!record.scoped) { b.addEnumMembers(record.name,record.values); for(const value of record.values) { constructorObjects.add(value); b.addVar(value); } }
    }
    for (const [name,record] of managed.names) registerNestedPaths(name,record);
    // A typedef/using alias of an unscoped enum can also qualify its enumerators.
    for (const [alias,target] of aliases) {
      let type=target, steps=0;
      while(aliases.has(type) && steps++<aliases.size) type=aliases.get(type);
      if (classTypes.has(type)) classTypes.add(alias);
      const record=[...declaredRecords.values()].find(r=>r.name===type && r.values&&!r.scoped);
      if(record) b.addEnumMembers(alias,record.values);
    }
    for (const decl of state.extra_declarations||[]) {
      const raw=typeof decl==='string'?decl:(decl.code||decl.text||'');
      if (cppStringPointerArray(raw))
        throw new Error('Code Professional: массив строковых указателей из старого парсера. Повторите «Парсить код» перед экспортом.');
      for (const objectName of constructorObjectNames(raw)) {
        if (constructorObjects.has(objectName) || structTypes.has(objectName) || variables[objectName] || aliases.has(objectName) ||
            defines.some(d=>d.name===objectName) ||
            helpers.some(([key,f])=>(f.name||key)===objectName))
          throw new Error('Дублирование имени объекта библиотеки: '+objectName);
        constructorObjects.add(objectName);
        b.addVar(objectName);
      }
    }
    // Keep raw primitive declarations and register the identifiers separately for UUID tagging.
    const staticObjects=new Set();
    const staticMacros=macroDeclarations.map(entry=>entry.macro);
    for (const raw of state.static_declarations||[]) {
      const decl=typeof raw==='string'?raw:(raw.code||raw.text||'');
      if (!/^\s*static\s+/.test(decl) || (singleBlockPackage && options.allowMultipleInstances!==true && !cppStringPointerArray(decl))) continue;
      const name=root.ino2ubiCompat.isolatedStaticName(decl, staticMacros);
      if (!name) throw new Error('Code Professional: неподдерживаемое глобальное static-объявление: '+decl);
      if (staticObjects.has(name) || structTypes.has(name) || variables[name] || constructorObjects.has(name) ||
          defines.some(d=>d.name===name) || helpers.some(([key,f])=>(f.name||key)===name))
        throw new Error('Конфликт имени глобальной static-переменной '+name);
      staticObjects.add(name);
      b.addVar(name);
    }
    const rawObjects=new Set();
    for (const raw of state.static_declarations||[]) {
      const decl=typeof raw==='string'?raw:(raw.code||raw.text||'');
      if (/^\s*static\b/.test(decl)) continue;
      const am=maskNonCode(decl).match(/^[\w\s]+?\b([A-Za-z_]\w*)\s*(?:\[|\{)/);
      const name=cppStringPointerArray(decl) || am?.[1];
      if (!name) continue;
      if (rawObjects.has(name) || staticObjects.has(name) || structTypes.has(name) || constructorObjects.has(name) || variables[name] ||
          defines.some(d=>d.name===name) || helpers.some(([key,f])=>(f.name||key)===name))
        throw new Error('Конфликт имени глобального объявления '+name+': имя уже используется другой глобальной сущностью блока.');
      rawObjects.add(name);
      b.addVar(name);
    }
    const includesFromSource=externalIncludes(state).map(s=>s.match(/"([^"]+)"/)[1]);
    const providedName=String(options.additionalHeaderFilename||'').trim();
    const headerName=providedName && /^(?!\.)[\w.-]+\.hpp?$/i.test(providedName) ? providedName : sanitizeName(name)+'.hpp';
    const provided=String(options.additionalHeader||'').trim();
    const hpp=provided ? provided+'\n' : '';
    const ownHpp=Boolean(hpp);
    // Never manufacture headers just because a helper function exists.
    const includes=(state.global_includes||[]).join('\n');
    // FIX18: Defensive guard for a FLProg 9.8.0 Professional crash at
    // Arduino.DeclaringElement>>declaringTypeString.  The crash occurred while
    // processing an imported MQTT block with constructor-initialized global
    // library objects.  Without an exported failing UBI we cannot identify
    // which SIXX field is invalid; refuse this unverified declaration shape
    // rather than knowingly creating a block that can crash FLProg.
    const unsafeCtorObjects=Object.entries(variables).filter(([n,v])=>
      v && v.role==='variable' &&
      /^[A-Za-z_]\w*(?:::[A-Za-z_]\w*)*$/.test(String(v.type||'')) &&
      !RECOGNIZED.has(v.type) &&
      /^\s*\(.*\)\s*$/.test(String(v.default||''))
    );
    if (unsafeCtorObjects.length) {
      const names=unsafeCtorObjects.map(([n,v])=>v.type+' '+n).join(', ');
      throw new Error('Code Professional: неподтверждённые объявления объектов с конструктором ('+names+'). FLProg 9.8.0 может аварийно завершиться (#declaringString). Экспорт остановлен для защиты проекта. Требуется проверенный образец Professional .ubi с такими объектами.');
    }
    const extraLines=(state.extra_declarations||[]).map(x=>typeof x==='string'?x:(x.code||x.text||''));
    const staticLines=(state.static_declarations||[]).map(x=>typeof x==='string'?x:(x.code||x.text||''));
    const variableEntries=Object.entries(variables).filter(([,v])=>v.role==='variable');
    const variableLines=new Map(variableEntries.map(([n,v])=>[n,(v.qualifiers ? v.qualifiers+' ' : '')+v.type+' '+n+(v.default!=null?' = '+v.default:'')+';']));
    // H3: Keep the original relative order of constructor objects, static declarations
    // and instance variables. FLProg concatenates all instances into one C++ TU;
    // changing the order can break constructor arguments and global initialization.
    // Metadata is derived by the parser from source positions, not from JS object iteration.
    function orderedGlobalDeclarations() {
      const order=state.declaration_order;
      if (!Array.isArray(order) || !order.length) {
        // Legacy projects without source-order metadata are deliberately rejected
        // when they mix constructor declarations and variables: guessing order is unsafe.
        if (extraLines.some(Boolean) && variableLines.size)
          throw new Error('H3: старый проект не содержит порядок глобальных объявлений. Повторите «Парсить код» перед экспортом.');
        return [...extraLines,...staticLines,...variableLines.values()].filter(Boolean).map(text=>({text,position:0}));
      }
      const placedVariables=new Set(), placedExtra=new Set(), placedStatic=new Set();
      const lines=[];
      for (const entry of [...order].sort((a,b)=>a.position-b.position)) {
        if (entry.kind==='variable' && variableLines.has(entry.name)) {
          if (placedVariables.has(entry.name)) throw new Error('H3: повторное глобальное объявление '+entry.name);
          lines.push({text:variableLines.get(entry.name),position:entry.position,name:entry.name}); placedVariables.add(entry.name);
        } else if (entry.kind==='extra' && extraLines[entry.index] !== undefined) {
          if (placedExtra.has(entry.index)) throw new Error('H3: повторный элемент extra '+entry.index);
          lines.push({text:extraLines[entry.index],position:entry.position,kind:'extra'}); placedExtra.add(entry.index);
        } else if (entry.kind==='static' && staticLines[entry.index] !== undefined) {
          if (placedStatic.has(entry.index)) throw new Error('H3: повторный элемент static '+entry.index);
          lines.push({text:staticLines[entry.index],position:entry.position}); placedStatic.add(entry.index);
        }
      }
      // Any newly-added variable has no source position. Appending it is safe
      // only when no other initializers depend on the new declaration.
      for (const [name,line] of variableLines) if (!placedVariables.has(name)) {
        if (extraLines.some(x=>x && new RegExp('\\b'+name+'\\b').test(x)))
          throw new Error('H3: объект зависит от добавленной переменной '+name+' без позиции в исходнике. Перепарсите скетч.');
        lines.push({text:line,position:Infinity});
      }
      for (let i=0;i<extraLines.length;i++) if (!placedExtra.has(i))
        throw new Error('H3: отсутствует позиция исходного объявления extra #'+i+'. Перепарсите скетч.');
      for (let i=0;i<staticLines.length;i++) if (!placedStatic.has(i))
        throw new Error('H3: отсутствует позиция исходного объявления static #'+i+'. Перепарсите скетч.');
      return lines.filter(line=>line.text);
    }
    const headerInc=ownHpp && !includesFromSource.includes(headerName)?'#include "'+headerName+'"\n':'';
    // FIX20 (diagnostic): emit helper functions in the SAME declare code-part.
    // FLProg 9.8.0 crashes at Arduino.DeclaringElement>>declaringTypeString
    // with one extra function-section code part in the MQTT Professional UBI.
    // Removing the separate function-section part tests this hypothesis while
    // retaining full helper bodies and all generated parameter/variable tags.
    // Defaults belong on a single declaration. Move them onto a synthetic
    // prototype only when the source did not already declare that signature.
    function splitDefaults(paramsText) {
      const text=String(paramsText||'');
      if (typeof splitTopLevel!=='function' || typeof findParameterDefault!=='function') return {proto:text,def:text};
      const protoParts=[], defParts=[];
      for (const part of splitFunctionParameters(text)) {
        const pos=findParameterDefault(part);
        protoParts.push(part.trim());
        defParts.push(pos===-1?part.trim():part.slice(0,pos).trim());
      }
      return {proto:protoParts.join(', '),def:defParts.join(', ')};
    }
    const declarations=orderedGlobalDeclarations();
    const {items:automatic,warnings:automaticWarnings}=automaticCommonDeclarations(options,declarations,helpers,macroDeclarations,variables,singleBlockPackage);
    const sharedDeclarations=new Set(automatic.map(item=>item.entry));
    for (const item of automatic) b.promoteDeclaration(item.name,item.isType);
    const signatureTypes=params=>cppSignatureKey(params,aliases);
    const transformBody=(source,locals)=>window.ino2ubiStringParams.transformScoped(source,stringParams,numericParams,locals,true);
    const explicitSignatures=new Set();
    for (const declaration of declarations) {
      const record=declaredRecords.get(declaration.text);
      if (record) {
        declaration.excluded=record.fields;
        if (record.methods) {
          const protectedNames=record.fields;
          if ([...protectedNames,...record.methods.flatMap(method=>[...method.names])].some(name=>structTypes.has(name)))
            throw new Error('Code Professional [CPP-TYPE-SCOPE]: член или параметр метода скрывает пользовательский тип.');
          const chunks=[];
          let cursor=0;
          for (const method of record.methods) {
            const methodNames=new Set([...protectedNames,...method.names]);
            const signatureNames=record.bleBase?new Set([...methodNames,'override']):methodNames;
            let body=declaration.text.slice(method.body,method.end);
            if (record.bleBase) {
              const locals=b.analyzeLocals(body,methodNames,'body');
              body=transformBody(body,locals);
            }
            chunks.push({text:declaration.text.slice(cursor,method.params),protectedNames,region:'expressions'},
              {text:declaration.text.slice(method.params,method.body),protectedNames:signatureNames,region:'expressions'},
              {text:body,protectedNames:methodNames,region:'body'});
            cursor=method.end;
          }
          chunks.push({text:declaration.text.slice(cursor),protectedNames,region:'expressions'});
          declaration.classBody=true;
          declaration.chunks=chunks;
          continue;
        }
        declaration.chunks=[{text:declaration.text,protectedOffsets:record.protectedOffsets,
          protectedNames:record.protectedOffsets?undefined:record.fields,region:'expressions'}];
        continue;
      }
      const open=maskNonCode(declaration.text).indexOf('(');
      if (open===-1) continue;
      const head=declaration.text.slice(0,open);
      const name=head.match(/\b([A-Za-z_]\w*)\s*$/);
      const tail=declaration.text.slice(open+1).match(/^([\s\S]*)\)(\s*(?:noexcept\s*)?;)$/);
      if (!name || !tail || !helperNames.has(name[1]) ||
          !/^[A-Za-z_][\w\s:<>,*&]*$/.test(head.slice(0,name.index).trim())) continue;
      declaration.prototype=name[1];
      declaration.excluded=new Set(parseFunctionParams(tail[1]).map(p=>p.name));
      if ([...declaration.excluded].some(name=>structTypes.has(name)))
        throw new Error('Code Professional [CPP-TYPE-SCOPE]: параметр прототипа скрывает пользовательский тип.');
      explicitSignatures.add(name[1]+'('+signatureTypes(tail[1])+')');
      declaration.chunks=[
        {text:head+'('},
        {text:tail[1],protectedNames:declaration.excluded},
        {text:')'+tail[2]}
      ];
    }
    const helperSignatures=helpers.map(([key,f])=>{
      const fn=f.name||key;
      const params=f.parameters||f.params||'';
      const p=splitDefaults(params);
      const head=(f.return_type||f.returnType||'void')+' '+fn+'(';
      const tail=')'+(f.suffix===' noexcept'?f.suffix:'');
      const excluded=new Set(parseFunctionParams(params).map(arg=>arg.name));
      if ([...excluded].some(name=>structTypes.has(name)))
        throw new Error('Code Professional [CPP-TYPE-SCOPE]: параметр функции скрывает пользовательский тип.');
      const localBody=f.body||'';
      const locals=analyzeSketchBody(localBody,key,excluded);
      const body=transformBody(localBody,locals);
      const explicit=explicitSignatures.has(fn+'('+signatureTypes(params)+')');
      const signature=text=>[{text:head},{text,protectedNames:excluded}];
      return {fn,position:Number.isInteger(f.start)?f.start:Infinity, text:params,localBody,locals,excluded,
        deducedReturn:(f.return_type||f.returnType||'').trim()==='auto',
        signature:fn+'('+signatureTypes(params)+')',
        prototype:explicit?null:[...signature(p.proto),{text:tail+';'}],
        chunks:[...signature(explicit?params:p.def),{text:tail+' {\n'},
          {text:body,protectedNames:excluded,region:'body'},{text:'\n}'}]};
    });
    // Keep helpers in Declare for FLProg's existing assembly path. Interleave definitions
    // with top-level declarations and insert forward prototypes before their first use.
    const declareChunks=[];
    const emit=chunks=>{ declareChunks.push(...chunks,{text:'\n'}); };
    const visible=new Set(), emitted=new Set();
    const families=new Map(), signatures=new Set();
    for (const helper of helperSignatures) {
      if (signatures.has(helper.signature))
        throw new Error('Code Professional [NAME-COLLISION]: повторное определение '+helper.signature);
      signatures.add(helper.signature);
      if (!families.has(helper.fn)) families.set(helper.fn,[]);
      families.get(helper.fn).push(helper);
    }
    const declarationPositions=new Map(Object.entries(variables).map(([name,v])=>[name,v.position]));
    for (const entry of state.declaration_order||[]) {
      if (entry.kind==='variable') declarationPositions.set(entry.name,entry.position);
      else if (entry.kind==='extra') {
        const alias=cppTypeAlias(extraLines[entry.index]||'');
        if (alias) declarationPositions.set(alias.name,entry.position);
        const record=declaredRecords.get(extraLines[entry.index]||'');
        if (record) { declarationPositions.set(record.name,entry.position); if(record.object) declarationPositions.set(record.object,entry.position); if(record.values&&!record.scoped) for(const value of record.values) declarationPositions.set(value,entry.position); }
        for (const name of constructorObjectNames(extraLines[entry.index])) declarationPositions.set(name,entry.position);
      } else if (entry.kind==='static') {
        const name=maskNonCode(staticLines[entry.index]||'').match(/\b([A-Za-z_]\w*)\s*(?:\[|\{|=|;)/)?.[1];
        if (name) declarationPositions.set(name,entry.position);
      }
    }
    for (const entry of macroDeclarations) declarationPositions.set(entry.macro.name,entry.position);
    function emitPrototype(helper,position) {
      if (!helper.prototype || emitted.has(helper)) return;
      if (position<helper.position) {
        if (helper.deducedReturn)
          throw new Error('Code Professional [CPP-INIT-ORDER]: вызов '+helper.fn+' до определения с выводимым типом auto.');
        const tokens=cppTokens(helper.prototype.map(part=>part.text).join(''));
        const later=tokens.find((t,i)=>!helper.excluded.has(t.text) &&
          declarationPositions.get(t.text)>position && cppNameAccess(tokens,i,undefined,aliases.has(t.text))!=='member');
        if (later)
          throw new Error('Code Professional [CPP-INIT-ORDER]: прототип '+helper.fn+' зависит от «'+later.text+'», объявленного позже.');
      }
      emit(helper.prototype);
      emitted.add(helper);
    }
    const sourceOrder=[...macroDeclarations,...declarations.filter(entry=>!sharedDeclarations.has(entry)),...helperSignatures]
      .sort((a,b)=>a.position-b.position);
    for (const entry of sourceOrder) {
      if (entry.macro) { emit(entry.chunks); continue; }
      if (entry.fn) visible.add(entry.fn);
      if (entry.prototype && !entry.fn) visible.add(entry.prototype);
      const recordOffsets=declaredRecords.get(entry.text)?.protectedOffsets;
      const regions=entry.classBody ? entry.chunks.map(chunk=>
        [chunk.text,b.analyzeLocals(chunk.text,chunk.protectedNames,chunk.region)]) :
        [[entry.text,entry.fn?null:b.analyzeLocals(entry.text,entry.excluded,'expressions')],[entry.localBody||'',entry.locals]];
      for (const [text,locals] of regions) {
        const tokens=cppTokens(text);
        for (let i=0;i<tokens.length;i++) {
          const {text:name,pos}=tokens[i];
          if (!helperNames.has(name) || visible.has(name) || recordOffsets?.has(pos)) continue;
          const access=cppNameAccess(tokens,i,locals?.isValueName);
          if (access==='member' || (access==='plain' && (locals?locals.binding(name,pos):entry.excluded?.has(name)))) continue;
          const family=families.get(name);
          if (family.length>1)
            throw new Error('Code Professional [CPP-OVERLOAD]: до первого обращения к '+name+' требуется явный прототип подходящей перегрузки.');
          emitPrototype(family[0],entry.position);
          visible.add(name);
        }
      }
      if (entry.fn) emitPrototype(entry,entry.position);
      emit(entry.chunks||[{text:entry.text,region:'expressions'}]);
    }
    emitCommonCode(b,inst,options.commonCode||{},defineNames,includes,headerInc);
    b.codePart(inst,'declare','stop','Общие типы и константы',automatic.map(item=>item.entry.text).join('\n'),
      {common:true});
    b.codePart(inst,'declare','stop','Объявления и функции',
      declareChunks.map(chunk=>chunk.text).join(''),{chunks:declareChunks});
    const instanceScope={isolateLocals:options.allowMultipleInstances===true};
    function emitBody(section, body, name) {
      body=String(body || '');
      const locals=analyzeSketchBody(body,section);
      const projected=projectAnnotatedAssignments(body,section,options,locals);
      if (!projected.length) {
        let transformed=transformBody(body,locals);
        if (section==='loop' && options.enableInput) transformed='if (En) {\n'+transformed+'\n}';
        b.codePart(inst,section,'stop',name,'{\n'+transformed+'\n}',instanceScope);
        return;
      }
      const conditionalParams=new Set([...Object.entries(state.variables),...(state.defines || []).map(info=>[info.name,info])]
        .filter(([,info])=>info.role==='parameter' && info.condition).map(([key])=>key));
      function transformSelected(text, scope, conditional) {
        const selected=key=>conditionalParams.has(key)===conditional;
        const numbers=numericParams.filter(selected);
        numbers.types=numericParams.types;
        return window.ino2ubiStringParams.transformScoped(text,stringParams.filter(selected),numbers,scope,true);
      }
      const pieces=[];
      let cursor=0;
      for (const part of projected) {
        pieces.push({text:body.slice(cursor,part.start)});
        const offset=part.bodyStart;
        const shifted={binding:(key,pos)=>locals.binding(key,pos+offset),
          isValueName:(key,pos)=>locals.isValueName(key,pos+offset),
          inLambda:pos=>locals.inLambda(pos+offset),isCapture:pos=>locals.isCapture(pos+offset)};
        const text=transformSelected(body.slice(offset,part.end),shifted,true);
        pieces.push({...part,text:part.wrapBody?'{\n'+text+'\n}':text});
        cursor=part.end;
      }
      pieces.push({text:body.slice(cursor)});
      // Keep one lexical body, even when FLProg omits some of the statements.
      // Temporary comment boundaries survive the existing whole-body parameter
      // transform. They are removed before any part is serialized.
      let marker='__ino2ubi_visibility_boundary__';
      while (body.includes(marker)) marker+='_';
      const boundary=index=>`\n/*${marker}${index}*/\n`;
      const combined='{\n'+pieces.map((part,index)=>boundary(index)+part.text).join('')+'\n}';
      const transformed=transformSelected(combined,b.analyzeLocals(combined),false);
      let full='', previous=0;
      for (let i=0;i<pieces.length;i++) {
        const at=transformed.indexOf(boundary(i),previous);
        if (at<0) throw new Error('visible: потеря границы условного фрагмента.');
        full+=transformed.slice(previous,at);
        if (i>0) pieces[i-1].end=full.length;
        pieces[i].start=i===0?0:full.length;
        previous=at+boundary(i).length;
      }
      full+=transformed.slice(previous);
      pieces.at(-1).end=full.length;
      const context={source:full,tokens:cppTokens(full),locals:b.analyzeLocals(full)};
      // Interleaved ordinary statements and references to locals declared in an
      // adjacent fragment require the native ordered layout on UBI re-import.
      const linked=pieces.some((part,index)=>{
        const tokens=context.tokens.filter(token=>part.start<=token.pos && token.pos<part.end);
        if (!part.condition) return index>0 && tokens.some(token=>!['{','}'].includes(token.text));
        return tokens.some(({text,pos})=>{
          const binding=context.locals.binding(text,pos);
          return binding && (binding.at<part.start || binding.at>=part.end);
        });
      });
      for (const [index,part] of pieces.entries()) {
        const text=full.slice(part.start,part.end);
        if (!text.trim()) continue;
        b.codePart(inst,section,'stop',`${name}${linked?' · связанные фрагменты':''} · ${index+1}`,text,{
          ...instanceScope,conditionType:part.conditionType || 'none',condition:part.condition,
          chunks:[{text,region:'body',...instanceScope,bodyRange:{context,start:part.start,end:part.end}}]});
      }
    }
    emitBody('setup',options.setupCode,'Инициализация');
    emitBody('loop',options.loopCode,'Основной цикл');
    const visibilityWarnings=configureCodeParts(b,inst,options,instanceScope.isolateLocals);
    const deps=includesFromSource;
    const unmatched=deps.filter(s=>!(hpp && s===headerName));
    // FIX32: detect source-header dependencies using the supplied archive's
    // filename inventory; never rewrite or silently remove source #include lines.
    const libraryAudit = window.ino2ubiLibraryAudit
      ? window.ino2ubiLibraryAudit.analyze(state.global_includes || [], { targetProfile: options.targetProfile })
      : {includes:[],groups:{flprog:[],rt_hw:[],other:[]},warnings:[]};
    const libraryGroups = libraryAudit.groups;
    const dependencyWarnings = libraryAudit.warnings;
    if (hpp && !/^(?!\.)[A-Za-z_][A-Za-z0-9_.-]*\.hpp?$/i.test(headerName)) throw new Error('Недопустимое имя заголовочного файла.');
    return {hpp,headerName: hpp?headerName:null,dependencies:[...new Set(unmatched)],
      libraryGroups, libraryAudit:libraryAudit.includes, warnings:[...dependencyWarnings,...automaticWarnings,...visibilityWarnings],
      filename:sanitizeName(name)};
  }
  // An imported Basic library becomes a package-level Professional library;
  // its logical ID is referenced by the single generated block. ByteArray
  // data is copied verbatim, without text decoding or newline conversion.
  function emitEmbeddedLibraries(b, main, instance, libraries) {
    const items = required(required(main, 'commonExtLibsLibrary'), 'items');
    const refs = required(instance, 'extLibsIDs');
    if (items.children.length || refs.children.length)
      throw new Error('Code Professional: в шаблоне уже есть встроенные библиотеки.');
    function entry(parent, name, value) {
      const element = b.ard(parent, name, value.type);
      b.core(element, 'name', 'String', value.name);
      if (value.type === 'VirtualDirectory') {
        const contents = b.core(element, 'contents', 'OrderedCollection');
        for (const child of value.entries) entry(contents, null, child);
      } else if (value.type === 'VirtualFile') {
        b.core(element, 'contents', 'ByteArray', value.hex);
      } else throw new Error('Code Professional: неизвестный элемент встроенной библиотеки.');
      if (value.extension !== undefined) b.core(element, 'extension', 'String', value.extension);
    }
    for (const directory of libraries) {
      const ext = b.ard(items, null, 'UserCodeMultiBlockExtLib');
      b.logicalId(ext);
      const library = b.ard(ext, 'content', 'CodeUserBlockLibrary');
      entry(library, 'directory', directory);
      b.core(refs, null, 'SmallInteger', required(ext, 'id').textContent);
    }
  }

  function verifyEmbeddedLibraries(xml, libraries) {
    // Round-trip the emitted SIXX to verify links, hierarchy and all bytes,
    // not merely the presence of an XML field or #include directive.
    const parsed = root.ino2ubiReverseParser.parse(utf16le(xml));
    const signature = value => value.type === 'VirtualDirectory' ?
      [value.type, value.name, value.extension, value.entries.map(signature)] :
      [value.type, value.name, value.extension, (value.hex ?? parsed.graph.nodes[value.contents.key].text).toUpperCase()];
    const actual = parsed.blocks[0]?.libraries;
    const common = parsed.tree?.shared?.externalLibraries;
    if (parsed.diagnostics.length || parsed.blocks.length !== 1 || actual?.length !== libraries.length ||
        common?.length !== libraries.length || JSON.stringify(actual.map(item => signature(item.directory))) !==
          JSON.stringify(libraries.map(signature)))
      throw new Error('Code Professional: проверка переноса встроенных библиотек не пройдена.');
  }

  function verifyNativeArrayResult(xml, plan) {
    const result=root.ino2ubiReverseParser.parse(utf16le(xml));
    const block=result.blocks[0], parent=result.tree?.shared;
    if (result.diagnostics.length || result.blocks.length!==1 || !parent || block.conditions.length!==plan.conditions.length)
      throw new Error('Параметрические массивы: новый граф SIXX не прошёл проверку.');
    const flatten=items=>items.flatMap(item=>item.kind==='folder'?flatten(item.items):[item]);
    const objects=new Map([...block.inputs,...block.outputs,...flatten(block.parameters)].map(item=>[item.key,item]));
    const conditionNames=new Map(block.conditions.map(item=>[item.key,item.name]));
    const parameterNames=new Map(Object.entries(plan.variables).filter(([,info])=>info.role==='parameter').map(([name,info])=>[info.alias || name,name]));
    function conditionParts(parts) {
      return parts.flatMap(part=>{
        if (part.kind==='link') return part.operator===undefined?[]:[part.operator];
        if (part.kind==='group') return [{parts:conditionParts(part.parts),not:part.isNot ?? false}];
        return [{parameter:parameterNames.get(objects.get(part.operand?.target?.key)?.name),operator:part.comparison,value:part.value,not:part.isNot ?? false}];
      });
    }
    for (const expected of plan.conditions) {
      const actual=block.conditions.find(item=>item.name===expected.name);
      if (!actual || JSON.stringify(conditionParts(actual.parts))!==JSON.stringify(expected.parts))
        throw new Error('Параметрические массивы: изменено условие '+expected.name+'.');
    }
    const fragments=[...parent.code.fragments,...block.code.fragments];
    if (fragments.length!==plan.fragments.length) throw new Error('Параметрические массивы: потеря условных фрагментов.');
    function sameTokens(actual,expected) {
      return actual.length===expected.length && !actual.some((token,i)=>{
        const original=expected[i];
        if (typeof original.text==='string') return token.kind!=='text' || token.text!==original.text ||
          Boolean(token.isComment)!==Boolean(original.isComment) || Boolean(token.isTextConstant)!==Boolean(original.isTextConstant);
        if (token.tag?.kind!==original.kind) return true;
        if (original.kind==='instance-uuid') return token.tag.target?.key!==block.key;
        const target=objects.get(token.tag.target?.key);
        return !target || target.name!==(original.kind==='parameter' ? plan.variables[original.name].alias || original.name : original.name);
      });
    }
    for (const [index,expected] of plan.fragments.entries()) {
      const actual=fragments[index];
      const samePlacement=actual.scope===(expected.common?'package':'instance') && actual.section===expected.section &&
        actual.position===expected.position && actual.codeName===expected.name && (actual.conditionType ?? 'none')===expected.conditionType &&
        conditionNames.get(actual.condition?.key)===expected.condition;
      if (!samePlacement || !sameTokens(actual.tokens,expected.tokens))
        throw new Error('Параметрические массивы: изменена структура фрагмента '+expected.name+'.');
    }
    for (const [name,tokens] of Object.entries(plan.outputTokens || {})) {
      const actual=block.outputs.find(item=>item.name===name), info=plan.variables[name];
      if (!actual || actual.hasVariable!==false || actual.label!==info.alias || actual.dataType?.type!==TYPE[info.type]+' class' ||
          (actual.conditionType ?? 'none')!==info.conditionType || conditionNames.get(actual.condition?.key)!==info.condition ||
          !sameTokens(actual.code,tokens)) throw new Error('Константные параметры: изменена нативная привязка выхода '+name+'.');
    }
  }

  function containerBlockOptions(entry,plan) {
    return {...entry,source:'',setupCode:'',loopCode:'',nativeContainerLayout:true,
      allowMultipleInstances:entry.allowMultipleInstances===false?false:plan.multiple,
      state:{variables:root.ino2ubiReverseProject.selectedContainerVariables(plan,plan.block),physicalPins:plan.block.physicalPins},
      commonCode:{},conditions:plan.block.conditions,codeParts:plan.block.codeParts,nativeContainerOutputs:plan.block.outputs,
      nativeParameterOrder:plan.block.parameterOrder};
  }

  // Recreate a graph from an already verified plan so edits use the same
  // condition evaluator and UUID projection as a regular UBI import.
  function buildContainerProjection(plan) {
    return build({template:root.ino2ubiProfessionalTemplate,nativeContainerLayout:true,
      parameters:root.ino2ubiReverseProject.selectedContainerVariables(plan,plan.shared),
      conditions:plan.shared.conditions,codeParts:plan.shared.codeParts,commonCode:{},
      blocks:[containerBlockOptions({name:'Professional'},plan)]});
  }

  // Native-container INO metadata reuses package generation. Shared code and
  // its parameter/condition library are emitted once, even with several blocks.
  function nativeContainerOptions(options) {
    const leaves = entries=>entries.flatMap(entry=>entry.blocks ? leaves(entry.blocks) : [entry]);
    const entries=options.blocks===undefined?[options]:leaves(options.blocks);
    const plans=entries.map(entry=>entry.state?.nativeContainerPlan);
    if (!plans.some(Boolean) && !entries.some(entry=>String(entry.source || '').includes('// INO2UBI_CONTAINER_REQUIRED'))) return options;
    if (plans.some(plan=>!plan?.complete)) throw new Error('Реконструкция нативного контейнера неполная.');
    const shared=plans[0].shared;
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    if (plans.some(plan=>!same(plan.shared,shared)) ||
        (Object.keys(options.parameters || {}).length && !same(options.parameters,shared.variables)) ||
        (options.blocks!==undefined && ((options.conditions?.length && !same(options.conditions,shared.conditions)) ||
          (options.codeParts?.length && !same(options.codeParts,shared.codeParts)) ||
          Object.keys(options.commonCode || {}).length)))
      throw new Error('Нельзя объединить разные общие контейнеры.');
    function convert(entry) {
      if (entry.blocks) return {...entry,blocks:entry.blocks.map(convert)};
      const plan=entry.state.nativeContainerPlan, source=String(entry.source || '');
      const fresh=root.parseArduinoCode(source);
      if (!same(fresh.nativeContainerPlan,plan) || root.ino2ubiReverseProject.reconstructionIssues(source).length ||
          entry.enableInput || entry.embeddedLibraries?.length || entry.additionalHeader ||
          (entry.allowMultipleInstances===true && !plan.multiple))
        throw new Error('Изменён исходник или ограничения экземпляров нативного контейнера.');
      const outputErrors=root.ino2ubiReverseProject.portableOutputErrors(entry.state,fresh,source);
      if (outputErrors.length) throw new Error(outputErrors.join('\n'));
      for (const [name,output] of Object.entries(plan.block.outputs || {})) {
        if (!fresh.nativeOutputBindings?.some(binding=>binding.name===name && binding.status==='active' &&
            binding.expression===output.expression)) throw new Error('Изменена привязка нативного выхода '+name+'.');
      }
      for (const field of ['functions','defines','conditions','codeParts','commonCode','physicalPins','specialArrays','nativeOutputBindings']) {
        if (!same(entry.state[field] ?? null,fresh[field] ?? null) ||
            (entry[field] !== undefined && !same(entry[field],fresh[field] ?? (field==='commonCode'?{}:[]))))
          throw new Error('Изменены настройки нативного контейнера: '+field);
      }
      if (!same(Object.keys(entry.state.variables).sort(),Object.keys(fresh.variables).sort()))
        throw new Error('Изменён интерфейс нативного контейнера.');
      for (const [name,info] of Object.entries(plan.block.variables)) {
        const current=entry.state.variables[name];
        if (!current || Object.keys(info).some(field=>!same(current[field],info[field])))
          throw new Error('Изменён интерфейс нативного контейнера: '+name);
      }
      return containerBlockOptions(entry,plan);
    }
    const sharedVariables=root.ino2ubiReverseProject.selectedContainerVariables(plans[0],shared);
    if (plans.some(plan=>!same(sharedVariables,root.ino2ubiReverseProject.selectedContainerVariables(plan,plan.shared))))
      throw new Error('Выбраны разные значения общих параметров контейнера.');
    return {...options,nativeContainerLayout:true,parameters:sharedVariables,
      conditions:shared.conditions,codeParts:shared.codeParts,commonCode:{},
      blocks:(options.blocks || [options]).map(convert)};
  }

  function build(options) {
    options=nativeContainerOptions(options);
    const b=createBuilder(options.template);
    const main=required(b.doc.documentElement,'mainBlock');
    const library=required(main,'blockInstancesLibrary');
    const items=required(library,'items');
    const prototype=children(items,'UserCodeMultiBlockBlockInstance')[0];
    if (!prototype) throw new Error('Не найден образец блока Code Professional.');
    const folderName=required(required(main,'mainParametrs'),'folderName');
    folderName.textContent=String(options.name||'Custom Block').trim();
    if (options.blocks===undefined) {
      if (options.state?.nativeArrayPlan) {
        const parent=b.createScope(main);
        emitNativeArrayParts(parent,main,options.state.nativeArrayPlan,true);
        parent.renderCode(main,[],false);
        options={...options,nativeArrayPackage:true};
      }
      const meta=configureBlock(b.createScope(prototype),prototype,options);
      if (options.embeddedLibraries?.length) {
        emitEmbeddedLibraries(b, main, prototype, options.embeddedLibraries);
        // A new standalone block with transferred libraries is an editable
        // copy, not the read-only template from which it was generated.
        for (const owner of [main,prototype]) required(owner,'isReadOnly').setAttribute('sixx.type','False');
      }
      const xml = serialize(b);
      if (options.state?.nativeArrayPlan) verifyNativeArrayResult(xml,options.state.nativeArrayPlan);
      if (options.embeddedLibraries?.length) verifyEmbeddedLibraries(xml, options.embeddedLibraries);
      return {xml,...meta};
    }
    if (options.embeddedLibraries?.length)
      throw new Error('Code Professional: перенос библиотек поддерживается только для одиночного Basic UBI.');

    const parent=b.createScope(main);
    const parameters=Object.fromEntries(Object.entries(options.parameters||{}).map(([name,info])=>
      [name,{...info,role:'parameter',scope:info?.scope??'common'}]));
    for (const [name,info] of Object.entries(parameters)) parent.parameter(main,name,info);
    emitCommonCode(parent,main,options.commonCode||{});
    configureCodeParts(parent,main,options,false,true);

    const blocksView=required(library,'userDataBlocksView');
    const viewItems=required(blocksView,'items');
    items.replaceChildren();
    viewItems.replaceChildren();
    // The single-block prototype stores the previous editor selection.
    const positionStore=required(main,'editorPositionStore');
    for (const field of ['expandElements','positionStoreDictionary'])
      required(positionStore,field).replaceChildren();
    textOf(positionStore,'selectedIdString','');
    const results=[];
    const leafNames=new Set();
    const leafScopes=[];
    function addBlocks(descriptors,contents,view,parentFolder=null,path=[]) {
      if (!Array.isArray(descriptors) || descriptors.length===0)
        throw new Error('Code Professional: список блоков или папка пусты.');
      for (const entry of descriptors) {
        if (!entry || typeof entry.name!=='string' || !entry.name.trim())
          throw new Error('Code Professional: блоку или папке требуется имя.');
        const location=[...path,entry.name];
        if (entry.blocks!==undefined) {
          if (Object.keys(entry).some(name=>!['name','blocks'].includes(name)))
            throw new Error('Code Professional: папка поддерживает только имя и список дочерних блоков.');
          const folder=b.ard(contents,null,'UserCodeMultiBlockLibraryesBlockInstancesFolder');
          b.logicalId(folder);
          const name=b.core(folder,'name','String',entry.name.trim());
          const children=b.core(folder,'items','OrderedCollection');
          if (parentFolder) b.linked(folder,'library',parentFolder);
          const shown=b.ard(view,null,'UserCodeMultiBlockEditorUserDataViewTreeFolder');
          b.logicalId(shown);
          const shownItems=b.core(shown,'items','OrderedCollection');
          b.linked(shown,'name',name);
          addBlocks(entry.blocks,children,shownItems,folder,location);
          continue;
        }
        if (entry.kind!==undefined)
          throw new Error('Code Professional: неподтверждённый узел иерархии: '+entry.kind);
        const block=b.cloneBlock(prototype);
        contents.appendChild(block);
        const shown=b.ard(view,null,'UserCodeMultiBlockEditorUserDataViewTreeElement');
        b.logicalId(shown);
        b.linked(shown,'object',block);
        b.core(shown,'altName','String',entry.altName||'');
        const source=String(entry.source||'');
        const config={...entry,state:entry.state || (source?root.parseArduinoCode(source):{}),
          setupCode:entry.setupCode ?? (source?root.extractFunctionBody(source,'setup'):''),
          loopCode:entry.loopCode ?? (source?root.extractFunctionBody(source,'loop'):'')};
        const scope=b.createScope(block,parent);
        try {
          results.push(configureBlock(scope,block,config,parameters,false));
        } catch (error) {
          const wrapped = new Error(`Блок «${location.join(' / ')}»: ${error.message}`,{cause:error});
          if (error.diagnosticTarget) wrapped.diagnosticTarget={...error.diagnosticTarget,blockId:entry.diagnosticBlockId,
            label:`Блок «${location.join(' / ')}»`};
          throw wrapped;
        }
        for (const name of scope.visibleNames()) leafNames.add(name);
        leafScopes.push({scope,name:location.join(' / '),blockId:entry.diagnosticBlockId});
      }
    }
    addBlocks(options.blocks,items,viewItems);
    for (const name of parent.visibleNames()) leafNames.delete(name);
    parent.validateForeignNames(leafNames,'Общий код пакета обращается к имени блока: ');
    const removed=new Set(options.removedSharedNames||[]);
    parent.validateForeignNames(removed,'Общее имя используется в коде пакета: ');
    for (const {scope,name,blockId} of leafScopes) {
      const local=new Set(scope.visibleNames());
      const foreign=new Set([...leafNames].filter(symbol=>!local.has(symbol)));
      try {
        scope.validateForeignNames(foreign,`Код блока «${name}» обращается к имени другого блока: `);
        scope.validateForeignNames(removed,'Общее имя используется в коде пакета: ');
      } catch (error) {
        if (error.diagnosticTarget) Object.assign(error.diagnosticTarget, { blockId, label:`Блок «${name}»` });
        throw error;
      }
    }
    const headers=new Map();
    for (const result of results) {
      if (!result.hpp) continue;
      const previous=headers.get(result.headerName);
      if (previous!==undefined && previous!==result.hpp)
        throw new Error('Code Professional: разные определения заголовка '+result.headerName);
      headers.set(result.headerName,result.hpp);
    }
    const [headerName,hpp]=headers.size===1?[...headers][0]:[null,''];
    return {xml:serialize(b),filename:sanitizeName(folderName.textContent),headerName,hpp,
      headers:[...headers].map(([name,text])=>({name,text})),
      dependencies:[...new Set(results.flatMap(result=>result.dependencies))].filter(name=>!headers.has(name)),
      warnings:[...new Set(results.flatMap(result=>result.warnings))]};
  }
  function freshLogicalId(used) {
    // FLProg uses SmallInteger logical IDs in this range.
    let id;
    do {
      const r = root.crypto && root.crypto.getRandomValues ?
        root.crypto.getRandomValues(new Uint32Array(1))[0]%150000000 : Math.floor(Math.random()*150000000);
      id=String(100000000+r);
    } while (used.has(id));
    used.add(id);
    return id;
  }

  function serialize(b) {
    b.finalizeReferences();
    // FLProg uses *logical* SmallInteger IDs to identify library blocks and their
    // nested components. The SIXX object ids/idrefs above are serialization-local
    // and must remain untouched. Template logical IDs must NOT be exported verbatim.
    // Regenerate all logical IDs once, after construction, and update the editor's
    // expandElements references to keep the internal graph consistent.
    const logicalFields=['id','oldId','nodeId'];
    const logicalNodes=Array.from(b.doc.getElementsByTagName('sixx.object')).filter(el=>
      logicalFields.includes(el.getAttribute(nameAttr)) && el.getAttribute('sixx.type')==='SmallInteger');
    const used=new Set();
    const map=new Map();
    for (const el of logicalNodes) {
      const oldId=el.textContent.trim();
      if (!/^\d+$/.test(oldId)) throw new Error('Некорректный внутренний ID Professional-блока.');
      const newId=freshLogicalId(used);
      if (map.has(oldId)) throw new Error('В образце повторяется внутренний ID: '+oldId);
      map.set(oldId,newId);
      el.textContent=newId;
    }
    for (const el of b.doc.getElementsByTagName('sixx.object')) {
      if (el.getAttribute('sixx.type')!=='UserCodeMiltiBlockEditorPositiomStore') continue;
      const expanded=child(el,'expandElements');
      if (!expanded) continue;
      for (const ref of expanded.children) {
        const replacement=map.get(ref.textContent.trim());
        if (replacement) ref.textContent=replacement;
      }
    }
    // extLibsIDs stores logical IDs, not SIXX idrefs. Keep those links in
    // sync with the newly generated IDs of package-level library objects.
    for (const el of b.doc.getElementsByTagName(XML_TYPE)) {
      if (el.getAttribute(nameAttr) !== 'extLibsIDs') continue;
      for (const ref of el.children) {
        const replacement = map.get(ref.textContent.trim());
        if (!replacement) throw new Error('Code Professional: отсутствует логический ID встроенной библиотеки.');
        ref.textContent = replacement;
      }
    }
    // FIX18: check every serialized type reference has an actual definition.
    const allNodes=Array.from(b.doc.getElementsByTagName('sixx.object'));
    const allIds=new Set(allNodes.map(x=>x.getAttribute(idAttr)).filter(Boolean));
    const unresolved=allNodes.filter(x=>x.getAttribute(refAttr) && !allIds.has(x.getAttribute(refAttr)));
    if (unresolved.length) throw new Error('Code Professional: отсутствует SIXX-объект для ссылки '+unresolved[0].getAttribute(refAttr));
    const typedNodes=allNodes.filter(x=>x.getAttribute('sixx.type')==='UserCodeMultiBlockInputOutput' || x.getAttribute('sixx.type')==='UserCodeMultiBlockStandartParametr');
    for (const el of typedNodes) {
      const dt=child(el,'type');
      if (!dt || (!dt.getAttribute('sixx.type') && !dt.getAttribute(refAttr)))
        throw new Error('Code Professional: у контакта или параметра отсутствует ссылка на тип данных.');
    }
    // XML normalizes literal CR characters on read. A character reference
    // preserves the original line endings in code and other string values.
    const xml=new XMLSerializer().serializeToString(b.doc).replace(/\r/g,'&#13;');
    const checked=new DOMParser().parseFromString(xml,'application/xml');
    ensureXml(checked);
    auditProfessionalStructure(checked);
    // Do not export an unresolvable input/output tag: that crashed FLProg (#isInput).
    const compiledTags=Array.from(checked.getElementsByTagName('sixx.object')).filter(
      el=>el.getAttribute('sixx.type')==='UserCodeMultiBlockUseInCodeInputOutputTag' &&
      el.parentElement?.getAttribute('sixx.type')==='UserCodeMultiBlockEditorCodeObject');
    for (const tag of compiledTags) {
      const obj=child(tag,'object');
      if (!obj || (!obj.getAttribute('sixx.type') && !obj.getAttribute(refAttr)))
        throw new Error('Повреждена ссылка контакта Code Professional.');
    }
    return xml;
  }
  // Structural audit based on actual Code Professional candidate UBI exports.
  // It validates the SIXX object graph without rewriting the working FIX24 code sections.
  function auditProfessionalStructure(doc) {
    ensureXml(doc);
    const root=doc.documentElement;
    const main=required(root,'mainBlock');
    const instances=required(required(main,'blockInstancesLibrary'),'items');
    function leafBlocks(items) {
      return Array.from(items.children).flatMap(node=>{
        const type=node.getAttribute('sixx.type');
        if (type==='UserCodeMultiBlockBlockInstance') return [node];
        if (type==='UserCodeMultiBlockLibraryesBlockInstancesFolder') return leafBlocks(required(node,'items'));
        throw new Error('Code Professional: недопустимый объект в иерархии блоков.');
      });
    }
    const blocks=leafBlocks(instances);
    if (!blocks.length) throw new Error('Code Professional: мультиблок не содержит блоков.');
    for (const inst of blocks) {
      if (!['True','False'].includes(required(inst,'isUseItOnce').getAttribute('sixx.type')))
        throw new Error('Code Professional: неверный флаг isUseItOnce.');
    }

    const nodes=Array.from(doc.getElementsByTagName('sixx.object'));
    const ids=new Map();
    const nodeOrder=new Map(nodes.map((node,i)=>[node,i]));
    for (const node of nodes) {
      const id=node.getAttribute(idAttr);
      if (id!==null) {
        if (ids.has(id)) throw new Error('Code Professional: повторяется sixx.id '+id);
        ids.set(id,node);
      }
    }
    for (const node of nodes) {
      const ref=node.getAttribute(refAttr);
      if (ref!==null && (!ids.has(ref) || nodeOrder.get(ids.get(ref))>=nodeOrder.get(node)))
        throw new Error('Code Professional: объект sixx.idref '+ref+' отсутствует или определён после ссылки.');
    }
    function checkScope(node,common,main) {
      if (required(node,'isCommon').getAttribute('sixx.type')!==(common?'True':'False') ||
          required(node,'isMain').getAttribute('sixx.type')!==(main?'True':'False'))
        throw new Error('Code Professional: неверная область секции или фрагмента кода.');
    }
    function conditionReference(node) {
      const target=ids.get(node.getAttribute(refAttr)) || node;
      if (target.getAttribute('sixx.type')!=='UserCodeMultiBlockCondition' ||
          nodeOrder.get(target)>nodeOrder.get(node))
        throw new Error('Code Professional: неверная SIXX-ссылка на условие.');
      return target;
    }
    function conditionsOf(owner,library) {
      const branch=child(owner,library);
      return branch?Array.from(required(branch,'items').children,conditionReference):[];
    }
    function auditConditionBinding(node,allowedConditions,label) {
      const mode=required(node,'conditionType');
      const value=(ids.get(mode.getAttribute(refAttr)) || mode).textContent;
      const condition=child(node,'condition');
      if (!['none','true','false'].includes(value) || (value==='none' ? condition :
        !condition || child(node,'conditionIsAvalible')?.getAttribute('sixx.type')!=='True'))
        throw new Error('Code Professional: неверный режим условия '+label+'.');
      if (condition && !allowedConditions.has(conditionReference(condition)))
        throw new Error('Code Professional: условие вне области '+label+'.');
    }
    function auditContacts(inst,allowedConditions) {
      let count=0;
      const contacts=new Set();
      for (const libName of ['inputsLibrary','outputsLibrary']) {
        const library=required(inst,libName);
        const items=required(library,'items');
        const expected=libName==='inputsLibrary'?'True':'False';
        if (library.getAttribute('sixx.type')!=='UserCodeMultiBlockInputsOutputsLibrary' ||
            required(library,'isInputs').getAttribute('sixx.type')!==expected || items.getAttribute('sixx.type')!=='OrderedCollection')
          throw new Error('Code Professional: неверная структура '+libName+'.');
        for (const entry of items.children) {
          const node=ids.get(entry.getAttribute(refAttr)) || entry;
          if (node.getAttribute('sixx.type')!=='UserCodeMultiBlockInputOutput' || contacts.has(node) ||
              required(node,'isInput').getAttribute('sixx.type')!==expected)
            throw new Error('Code Professional: недопустимый объект в '+libName);
          contacts.add(node);
          const type=required(node,'type'), name=required(node,'name'), label=required(node,'label');
          const dataType=(ids.get(type.getAttribute(refAttr)) || type).getAttribute('sixx.type');
          const variable=required(node,'hasVariable').getAttribute('sixx.type');
          const code=child(node,'code'), available=required(node,'conditionIsAvalible').getAttribute('sixx.type');
          if (!dataType?.endsWith('DataType class') || !node.getAttribute(idAttr) ||
              required(node,'id').getAttribute('sixx.type')!=='SmallInteger' || !/^\d+$/.test(required(node,'id').textContent) ||
              name.getAttribute('sixx.type')!=='String' || !name.textContent || label.getAttribute('sixx.type')!=='String' ||
              required(node,'conditionType').getAttribute('sixx.type')!=='Symbol' ||
              available!==(child(node,'condition')?'True':'False') || !['True','False'].includes(variable) ||
              (expected==='True' ? variable!=='True' : code?.getAttribute('sixx.type')!=='OrderedCollection' || !code.children.length))
            throw new Error('Code Professional: неполное определение контакта '+name.textContent+'.');
          auditConditionBinding(node,allowedConditions,'контакта');
          const tags=required(node,'useInCodeTags');
          if (tags.getAttribute('sixx.type')!=='OrderedCollection' || Array.from(tags.children).some(slot=>{
            const tag=ids.get(slot.getAttribute(refAttr)) || slot;
            const target=child(tag,'object');
            return tag.getAttribute('sixx.type')!=='UserCodeMultiBlockUseInCodeInputOutputTag' || !target ||
              (ids.get(target.getAttribute(refAttr)) || target)!==node;
          })) throw new Error('Code Professional: неверная обратная ссылка тега контакта '+name.textContent+'.');
          count++;
        }
      }
      return count;
    }
    const mainConditions=conditionsOf(main,'conditionsLibrary');
    function auditCodeData(codeData,common,mainScope,inst,allowedConditions) {
      checkScope(codeData,common,mainScope);
      let parts=0;
      for (const sectionName of ['declare','setup','loop','function']) {
        const section=required(codeData,sectionName+'Section');
        checkScope(section,common,mainScope);
        const positions=sectionName==='function'?['code']:['start','stop',...(sectionName==='loop'?['insept']:[])];
        for (const pos of positions) {
          const holder=child(section,pos+'Part');
          if (!holder) {
            if (pos==='insept') continue; // not every FLProg template uses the insertion slot
            throw new Error('Code Professional: отсутствует '+sectionName+'.'+pos+'Part');
          }
          checkScope(holder,common,mainScope);
          const items=required(holder,'items');
          for (const part of children(items,'UserCodeMultiBlockCodePartsInstance')) {
            parts++;
            checkScope(part,common,mainScope);
            auditConditionBinding(part,allowedConditions,'фрагмента кода');
            const sectionValue=required(part,'section').textContent;
            const positionValue=required(part,'position').textContent;
            if (sectionValue!==sectionName || positionValue!==(pos==='code'?'neitral':pos==='insept'?'insert':pos))
              throw new Error('Code Professional: несоответствие метаданных секции '+sectionName+'.'+pos);
            const codeText=required(part,'codeText');
            if (codeText.getAttribute('sixx.type')!=='OrderedCollection')
              throw new Error('Code Professional: повреждён codeText.');
            for (const edit of Array.from(codeText.children)) {
              if (edit.getAttribute('sixx.type')!=='UserCodeMultiBlockEditorCodeObject')
                throw new Error('Code Professional: недопустимый объект кода.');
              const kind=required(edit,'type').textContent;
              if (kind!=='plainText' && kind!=='codeTag')
                throw new Error('Code Professional: неизвестный тип объекта кода '+kind);
              const val=required(edit,'value');
              if (kind==='plainText' && val.getAttribute('sixx.type')!=='String')
                throw new Error('Code Professional: повреждён текст программы.');
              if (kind==='codeTag' && !val.getAttribute('sixx.type') && !val.getAttribute(refAttr))
                throw new Error('Code Professional: повреждён тег программы.');
              if (kind==='codeTag') {
                const tag=ids.get(val.getAttribute(refAttr)) || val;
                const type=tag.getAttribute('sixx.type');
                const target=child(tag,'object');
                if (type==='UserCodeMultiBlockUseInCodeMultiBlockUUIDTag' &&
                    (target || required(tag,'id').getAttribute('sixx.type')!=='SmallInteger'))
                  throw new Error('Code Professional: неверный тег идентификатора мультиблока.');
                if (type==='UserCodeMultiBlockUseInCodeUUIDTag' &&
                    (common || !target || ids.get(target.getAttribute(refAttr))!==inst ||
                     required(tag,'id').getAttribute('sixx.type')!=='SmallInteger'))
                  throw new Error('Code Professional: неверная ссылка тега на экземпляр блока.');
              }
            }
          }
        }
      }
      return parts;
    }
    let parts=auditCodeData(required(main,'codeData'),true,true,null,new Set(mainConditions));
    let contacts=0;
    for (const inst of blocks) {
      const commonConditions=new Set([...mainConditions,...conditionsOf(inst,'commonConditionsLibrary')]);
      const instanceConditions=new Set([...commonConditions,...conditionsOf(inst,'instanceConditionsLibrary')]);
      contacts+=auditContacts(inst,instanceConditions);
      parts+=auditCodeData(required(inst,'commonCodeData'),true,false,inst,commonConditions)+
        auditCodeData(required(inst,'codeData'),false,false,inst,instanceConditions);
    }
    for (const tag of nodes) {
      const type=tag.getAttribute('sixx.type');
      if (!['UserCodeMultiBlockUseInCodeInputOutputTag','UserCodeMultiBlockUseInCodeStandartParametrTag'].includes(type)) continue;
      const slot=required(tag,'object');
      const target=ids.get(slot.getAttribute(refAttr)) || slot;
      const contact=type==='UserCodeMultiBlockUseInCodeInputOutputTag';
      if (target.getAttribute('sixx.type')!==(contact?'UserCodeMultiBlockInputOutput':'UserCodeMultiBlockStandartParametr') ||
          required(tag,'id').getAttribute('sixx.type')!=='SmallInteger' ||
          (contact && !Array.from(required(target,'useInCodeTags').children).some(entry=>(ids.get(entry.getAttribute(refAttr)) || entry)===tag)))
        throw new Error('Code Professional: тег ссылается на неверное определение интерфейса.');
    }
    if (!parts) throw new Error('Code Professional: отсутствуют секции C++ кода.');
    return {parts,contacts,objects:ids.size};
  }
  function utf16le(s) {
    const v=new Uint8Array(2+s.length*2); v[0]=255;v[1]=254;
    for(let i=0;i<s.length;i++){const n=s.charCodeAt(i);v[2+2*i]=n&255;v[3+2*i]=n>>>8;}return v;
  }
  root.ino2ubiProfessional={build,buildContainerProjection,utf16le,freshLogicalId,validateParameterDefault,serializeCharParameter,collectStringParameters,parameterEditorOptions,
    appendPhysicalPin,physicalPinType,digitalInputCharacteristic,physicalPinName,validatePhysicalPins,
    appendSpecialArray,arrayFilterClass,validateSpecialArrays,
    conditionOperandOptions,conditionLinks:CONDITION_LINKS,codePartSections:CODE_PART_SECTIONS,codePartPositions,inspectCodeLayout,
    parameterTypes:Object.freeze([...RECOGNIZED])};
})(window);
