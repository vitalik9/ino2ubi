/* Read-only eligibility analysis using the existing C++ tree and parameter proof. */
(function(root) {
  'use strict';
  const roles=['input','output','parameter','variable'];
  const field=(n,k)=>n?.childForFieldName(k);
  const same=(a,b)=>a&&b&&a.startIndex===b.startIndex&&a.endIndex===b.endIndex;
  const scopes=new Set(['function_declarator','function_definition','compound_statement','for_statement',
    'for_range_loop','if_statement','while_statement','switch_statement','catch_clause','lambda_expression',
    'namespace_definition','class_specifier','struct_specifier','union_specifier']);
  const declarations=new Set(['declaration','parameter_declaration','optional_parameter_declaration','field_declaration','for_range_loop']);
  const scalar=t=>Object.hasOwn(TYPE_MAPPING,t);
  const own=(o,k)=>Object.hasOwn(o||{},k)?o[k]:undefined;
  function declarator(n) {
    const shape=[];
    while (n&&!['identifier','field_identifier'].includes(n.type)) {
      shape.push(n.type);
      n=field(n,'declarator')||(['reference_declarator','parenthesized_declarator'].includes(n.type)?n.namedChildren.at(-1):null);
    }
    return {node:n,shape};
  }
  function controllers(state) {
    const names=new Set();
    function visit(parts) {
      for (const part of parts||[]) {
        if (typeof part.parameter==='string') names.add(part.parameter);
        visit(part.parts);
      }
    }
    for (const c of state.conditions||[]) visit(c.parts);
    for (const g of state.visibilityGroups||[]) names.add(g.selector);
    return names;
  }
  // FLProg_Network 9.9.0, src/flprog{Mqtt,Ntp}UserBlocks.h. Only the
  // exact control overloads and by-value scalar slots are evidence here.
  const controlSignatures = [
    {header:'flprogMqttUserBlocks.h', factory:'flpMqttBlocks', type:'FLProgMqttUserBlocks', args:11,
      values:{1:'bool',2:'bool',3:'bool',5:'long',9:'long',10:'long'}},
    {header:'flprogNtpUserBlocks.h', type:'FLProgNtpUserBlock', args:8,
      values:{1:'bool',2:'bool',4:'long',5:'long',6:'long',7:'long'}}
  ];

  function collect(tree,source,parsed) {
    const global={bindings:new Map(),kind:'global'};
    const symbols=[], uses=[], declared=new Set(), functions=new Map(), referenceReturns=new Set(), recordScopes=new Map();
    const macros=cppDirectives(source).filter(d=>d.kind==='define').map(d=>cppMacroDefinition(d.raw)).filter(Boolean);
    const macroNames=new Set(macros.map(m=>m.name));
    const literalMacros=new Set(macros.filter(m=>!m.parameters&&/^(?:true|false|[+-]?\d+(?:\.\d+)?[uUlLfF]*)$/.test(m.value)).map(m=>m.name));
    const prototypes=new Set();
    const lines=[0];
    for (let i=source.indexOf('\n');i>=0;i=source.indexOf('\n',i+1)) lines.push(i+1);
    function walk(node,parent,fn) {
      const scoped=scopes.has(node.type)&&!(node.type==='function_declarator'&&parent.kind==='function_definition');
      const scope=scoped?{parent,bindings:new Map(),kind:node.type}:parent;
      if (['class_specifier','struct_specifier','union_specifier'].includes(node.type)&&field(node,'name')&&field(node,'body')) {
        const name=field(node,'name').text;
        const records=recordScopes.get(name)||[];
        records.push(scope); recordScopes.set(name,records);
      }
      if (node.type==='function_declarator'&&scoped) {
        const name=declarator(node).node?.text;
        if (name) prototypes.add(name);
      }
      if (node.type==='function_definition') {
        const signature=field(node,'declarator');
        const signatureInfo=declarator(signature);
        const name=signatureInfo.node?.text;
        if (name&&signatureInfo.shape.some(t=>/reference|pointer/.test(t))) referenceReturns.add(name);
        fn=name||'<method>';
        if (name&&parent===global) {
          const list=functions.get(name)||[];
          const params=(field(signature,'parameters')?.namedChildren||[]).map(p=>({
            type:field(p,'type')?.text,shape:declarator(field(p,'declarator')).shape,
            constant:p.children.some(c=>c.type==='type_qualifier'&&c.text==='const')
          }));
          list.push(params);
          functions.set(name,list);
        }
      }
      if (declarations.has(node.type)) {
        for (const child of node.childrenForFieldName('declarator')) {
          const d=declarator(child);
          if (!d.node||d.shape.includes('function_declarator')) continue;
          const name=d.node.text, type=field(node,'type')?.text||'';
          const qualifiers=node.children.filter(c=>['type_qualifier','storage_class_specifier'].includes(c.type)).map(c=>c.text);
          const formal=node.type.includes('parameter_declaration'), local=scope!==global;
          const symbol={
            name,type,position:d.node.startIndex,declarationPosition:node.startIndex,
            scope:formal?'parameter':local?(fn?'local':'member'):'global',function:fn||null,
            qualifiers,shape:d.shape,constant:qualifiers.some(q=>['const','constexpr'].includes(q)),
            storage:local?(qualifiers.includes('static')?'static':formal?'argument':'automatic'):'global',
            initialized:child.type==='init_declarator',reads:0,writes:0,uses:[],uncertainties:[]
          };
          symbols.push(symbol); declared.add(d.node.startIndex);
          if (!scope.bindings.has(name)) scope.bindings.set(name,[]);
          scope.bindings.get(name).push(symbol);
        }
      }
      if (['identifier','field_identifier'].includes(node.type)) uses.push({node,scope,fn});
      node.namedChildren.forEach(child=>walk(child,scope,fn));
    }
    walk(tree,global,null);
    function binding(scope,node) {
      if (node.type==='field_identifier') {
        const parent=node.parent, object=field(parent,'argument');
        if (parent?.type!=='field_expression'||object?.type!=='identifier') return null;
        const receiver=binding(scope,object);
        const records=recordScopes.get(receiver?.type.replace(/^(?:struct|class|union)\s+/,''));
        if (records?.length!==1) return null;
        return records[0].bindings.get(node.text)?.at(-1)||null;
      }
      if (node.parent?.type==='qualified_identifier') {
        if (field(node.parent,'scope')) return null;
        scope=global;
      }
      for (;scope;scope=scope.parent) {
        const list=scope.bindings.get(node.text)||[];
        const visible=list.filter(s=>s.position<=node.startIndex||['class_specifier','struct_specifier'].includes(scope.kind));
        if (visible.length) return visible.at(-1);
      }
      return null;
    }
    const directives=cppDirectives(source);
    const directHeaders=new Map();
    let depth=0;
    for (const directive of directives) {
      if (['if','ifdef','ifndef'].includes(directive.kind)) depth++;
      if (directive.kind==='endif') depth--;
      const header=depth===0 && /^\s*#\s*include\s*<([^>]+)>\s*$/.exec(directive.raw)?.[1];
      if (header && !directHeaders.has(header)) directHeaders.set(header,directive.position);
    }
    const activeSignatures=controlSignatures.filter(entry=>directHeaders.has(entry.header));
    const sourceTokens=activeSignatures.length ? cppTokens(source) : [];
    const verifiedRoleReads=new Map();
    const changedMacros=new Set([...macroNames,...directives.filter(d=>d.kind==='undef')
      .map(d=>/^\s*#\s*undef\s+(\w+)/.exec(d.raw)?.[1]).filter(Boolean)]);
    const ntpType='FLProgNtpUserBlock';
    const ntpObject=(node,scope)=>{
      if (node?.type!=='identifier' || changedMacros.has(node.text) || changedMacros.has(ntpType) || recordScopes.has(ntpType)) return false;
      const receiver=binding(scope,node);
      return receiver && receiver.type===ntpType && receiver.shape.length===0 && receiver.scope!=='parameter' &&
        sourceTokens.filter(token=>token.text===ntpType).length===1;
    };
    if (activeSignatures.length && !sourceTokens.some(token=>['using','##'].includes(token.text))) for (const {node,scope} of uses) {
      const arg=node.parent;
      if (node.type!=='identifier' || changedMacros.has(node.text)) continue;
      const actual=binding(scope,node);
      if (actual?.scope!=='global') continue;
      // FLProgNtpUserBlock::ntp is FLProgNetworkNtp, whose busy() const
      // returns bool. Both operands of this logical operator are scalars.
      if (actual.type==='bool' && arg?.type==='binary_expression' && /^(?:&&|\|\|)$/.test(field(arg,'operator')?.text) &&
          directHeaders.get('flprogNtpUserBlocks.h')<node.startIndex && !changedMacros.has('ntp') && !changedMacros.has('busy')) {
        const other=same(field(arg,'left'),node) ? field(arg,'right') : field(arg,'left');
        const method=field(other,'function'), member=field(method,'argument');
        if (other?.type==='call_expression' && field(other,'arguments')?.namedChildren.length===0 &&
            field(method,'field')?.text==='busy' && field(method,'operator')?.text==='.' &&
            field(member,'field')?.text==='ntp' && field(member,'operator')?.text==='.' && ntpObject(field(member,'argument'),scope))
          verifiedRoleReads.set(node.startIndex,actual.type);
      }
      if (arg?.type!=='argument_list') continue;
      const callee=field(arg.parent,'function');
      if (field(callee,'field')?.text!=='control' || field(callee,'operator')?.text!=='.' || changedMacros.has('control')) continue;
      const receiver=field(callee,'argument');
      const index=arg.namedChildren.findIndex(item=>same(item,node));
      for (const {header,type,factory,args,values} of activeSignatures) {
        if (directHeaders.get(header)>=node.startIndex || arg.namedChildren.length!==args || values[index]!==actual.type ||
            changedMacros.has(type) || recordScopes.has(type)) continue;
        const calleeFactory=field(receiver,'function');
        const resolved=factory ? receiver?.type==='call_expression' && calleeFactory?.type==='identifier' &&
          calleeFactory.text===factory && field(receiver,'arguments')?.namedChildren.length===0 &&
          !binding(scope,calleeFactory) && !functions.has(factory) && !prototypes.has(factory) && !changedMacros.has(factory) :
          ntpObject(receiver,scope);
        if (resolved) verifiedRoleReads.set(node.startIndex,actual.type);
      }
    }
    let proof=new Map();
    try { proof=new Map(root.ino2ubiProfessional.analyzeParameterSubstitution(source,parsed,verifiedRoleReads).map(p=>[p.name,p])); }
    catch (_) { /* No substitution proof means no transfer to parameter. */ }
    const provenReads=new Map([...proof].map(([name,candidate])=>[name,new Set(
      candidate.uses.map(use=>lines[use.line-1]+use.column-1))]));
    function uncertain(s,reason) { if (!s.uncertainties.includes(reason)) s.uncertainties.push(reason); }
    function access(node,s,fn,scope) {
      let read=true,write=false,alias=false,current=node.type==='field_identifier'&&node.parent?.type==='field_expression'?node.parent:node;
      const section=['setup','loop'].includes(fn)?fn:fn?'function':'declaration';
      // Follow the lvalue's object, keeping member names and array indices separate.
      while (current.parent&&(current.parent.type==='parenthesized_expression'||
          (['subscript_expression','field_expression'].includes(current.parent.type)&&same(field(current.parent,'argument'),current))||
          (current.parent.type==='qualified_identifier'&&!field(current.parent,'scope')))) current=current.parent;
      const parent=current.parent;
      const directValue=n=>{
        if (!n) return false;
        if (['number_literal','char_literal','true','false'].includes(n.type)) return true;
        if (n.type==='identifier') {
          const value=binding(scope,n);
          return value?scalar(value.type)&&value.type!=='String'&&!value.shape.some(t=>/pointer|reference|array/.test(t)):literalMacros.has(n.text);
        }
        return false;
      };
      if (parent?.type==='binary_expression') {
        const other=same(field(parent,'left'),current)?field(parent,'right'):field(parent,'left');
        if (other&&['identifier','field_expression','subscript_expression'].includes(other.type)&&!directValue(other))
          uncertain(s,'Оператор с объектом или неизвестным типом может принимать ссылку.');
      }
      if (parent?.type==='assignment_expression'&&same(field(parent,'right'),current)) {
        const target=field(parent,'left');
        if (target?.type==='identifier'&&!directValue(target)&&binding(scope,target)?.type!=='String')
          uncertain(s,'Присваивание объекту или неизвестной переменной может принимать ссылку.');
      }
      for (let ancestor=parent;ancestor&&ancestor.type!=='compound_statement';ancestor=ancestor.parent) {
        if (['sizeof_expression','alignof_expression','decltype','static_assert_declaration','template_argument_list','array_declarator','case_statement','lambda_capture_specifier'].includes(ancestor.type))
          uncertain(s,'Использование требует исходного типа, константного выражения или области видимости.');
        if (ancestor.type==='init_declarator'&&declarator(field(ancestor,'declarator')).shape.includes('reference_declarator')) {
          alias=true; uncertain(s,'Привязка ссылки: возможна косвенная запись.');
        }
        if (ancestor.type==='return_statement'&&fn&&referenceReturns.has(fn))
          uncertain(s,'Возврат ссылки требует адресуемого хранилища.');
      }
      if (parent?.type==='assignment_expression'&&same(field(parent,'left'),current)) {
        write=true; read=field(parent,'operator')?.text!=='=';
      } else if (parent?.type==='update_expression') write=true;
      else if (parent?.type==='pointer_expression'&&field(parent,'operator')?.text==='&') {
        alias=true; uncertain(s,'Взятие адреса: возможна косвенная запись.');
      } else if (parent?.type==='init_declarator'&&same(field(parent,'value'),current)&&declarator(field(parent,'declarator')).shape.includes('reference_declarator')) {
        alias=true; uncertain(s,'Привязка ссылки: возможна косвенная запись.');
      } else if (parent?.type==='initializer_list') {
        const owner=parent.parent?.parent;
        if (owner?.type!=='declaration'||!scalar(field(owner,'type')?.text)) {
          alias=true; uncertain(s,'Список инициализации может передавать значение в неизвестный конструктор.');
        }
      } else if (parent?.type==='argument_list') {
        const callee=field(parent.parent,'function');
        const index=parent.namedChildren.findIndex(arg=>same(arg,current));
        const signatures=callee?.type==='identifier'&&!binding(scope,callee)&&!macroNames.has(callee.text)&&!prototypes.has(callee.text)?functions.get(callee.text):null;
        const formal=signatures?.length===1?signatures[0][index]:null;
        const proven=s.scope==='global'&&provenReads.get(s.name)?.has(node.startIndex);
        if ((!formal&&!proven)||(formal&&(!scalar(formal.type)||formal.shape.some(t=>/pointer|array|reference/.test(t))))) {
          alias=true;
          if (formal&&!formal.constant&&formal.shape.includes('reference_declarator')) write=true;
          uncertain(s,formal?'Передача по ссылке или указателю требует адресуемого значения.':'Неизвестная сигнатура вызова: возможна передача по ссылке или указателю.');
        }
      } else if (parent?.type==='call_expression'&&same(field(parent,'function'),current)) uncertain(s,'Вызов метода или функционального объекта может менять состояние.');
      if (read) s.reads++;
      if (write) s.writes++;
      s.uses.push({position:node.startIndex,section,function:fn||null,read,write,alias});
    }
    for (const {node,scope,fn} of uses) {
      if (declared.has(node.startIndex)) continue;
      const s=binding(scope,node);
      if (s) access(node,s,fn,scope);
    }
    const entries={}, helpers=root.parseFunctions(source,entries);
    const recognized=[...Object.values(entries),...Object.values(helpers)];
    const globals=symbols.filter(s=>s.scope==='global'), names=new Set(globals.map(s=>s.name));
    for (const fn of recognized) {
      const body=source.slice(fn.bodyOpen+1,fn.end-1);
      try {
        const bindings=cppLocalBindings(body,names,new Set(fn.parsed_params.map(p=>p.name)));
        const tokens=cppTokens(body);
        for (let i=0;i<tokens.length;i++) {
          const token=tokens[i], s=globals.find(item=>item.name===token.text);
          if (!s) continue;
          const access=cppNameAccess(tokens,i,bindings.isValueName);
          if (access==='member'||access==='plain'&&bindings.binding(s.name,token.pos)) continue;
          if (!s.uses.some(u=>u.position===fn.bodyOpen+1+token.pos)) uncertain(s,'Обращение к имени не удалось однозначно сопоставить с объявлением.');
        }
        for (const s of globals) for (const use of s.uses.filter(u=>u.position>fn.bodyOpen&&u.position<fn.end)) {
          const offset=use.position-fn.bodyOpen-1;
          if ((bindings.binding(s.name,offset)&&source.slice(use.position-2,use.position)!=='::')||bindings.inLambda(offset)) uncertain(s,'Область имени неоднозначна для генератора C++.');
        }
      } catch (error) {
        const tokens=new Set(cppTokens(body).map(t=>t.text));
        for (const s of globals) if (tokens.has(s.name)) uncertain(s,'Область имени не подтверждена генератором C++: '+error.message);
      }
    }
    for (const s of globals) if (s.uses.some(u=>u.function&&!recognized.some(fn=>u.position>fn.bodyOpen&&u.position<fn.end)))
      uncertain(s,'Обращение в функции или методе вне разобранных функций Arduino.');
    if (/\busing\s+namespace\b/.test(maskNonCode(source)))
      globals.forEach(s=>uncertain(s,'Директива using namespace требует разрешения имён C++.'));
    if (macros.some(m=>cppTokens(m.value).some(t=>t.text==='##')||/##/.test(maskNonCode(m.value))))
      globals.forEach(s=>uncertain(s,'Склейка токенов макроса может создавать обращения к именам переменных.'));
    const branches=[];
    for (const directive of directives) {
      if (directive.kind==='include') continue;
      const tokens=new Set(cppTokens(directive.raw).map(t=>t.text));
      for (const s of globals) if (tokens.has(s.name)) uncertain(s,'Препроцессор: имя используется в директиве.');
      if (['if','ifdef','ifndef'].includes(directive.kind)) branches.push(directive.position);
      if (directive.kind==='endif') {
        const start=branches.pop();
        if (start===undefined) {
          globals.forEach(s=>uncertain(s,'Непарная директива препроцессора.'));
          continue;
        }
        const branchNames=new Set(cppTokens(source.slice(start,directive.end)).map(t=>t.text));
        for (const s of globals) if (branchNames.has(s.name)) uncertain(s,'Имя используется в альтернативной ветви препроцессора.');
      }
    }
    if (branches.length) globals.forEach(s=>uncertain(s,'Незавершённая условная ветвь препроцессора.'));
    for (const list of global.bindings.values()) if (list.length>1) list.forEach(s=>uncertain(s,'Повторное глобальное объявление имени.'));
    function lineAt(position) {
      let left=0,right=lines.length;
      while (left+1<right) {
        const mid=(left+right)>>1;
        if (lines[mid]<=position) left=mid; else right=mid;
      }
      return left+1;
    }
    for (const s of symbols) {
      s.line=lineAt(s.position);
      for (const use of s.uses) use.line=lineAt(use.position);
    }
    return {symbols,proof};
  }
  function safeInitializer(name,type,value) {
    try { return root.ino2ubiProfessional.normalizeRoleDefault(name,type,String(value))!==null; }
    catch (_) { return false; }
  }
  function unavailable(state,mode,reason) {
    const denied=()=>Object.fromEntries(roles.map(role=>[role,{allowed:false,reasons:[reason]}]));
    return {mode,complete:false,reason,
      variables:Object.entries(state?.variables||{}).map(([name,info])=>({
        name,type:info.type,role:info.role,scope:'global',reads:null,writes:null,categories:denied()
      })),
      definitions:(state?.defines||[]).map(info=>({name:info.name,type:info.type,role:info.role,scope:'macro',categories:denied()}))
    };
  }
  function analyze(source,{state,mode='professional'}={}) {
    if (!['basic','professional'].includes(mode)) throw new Error('Неизвестный формат экспорта: '+mode);
    source=String(source||'');
    let parsed;
    try { parsed=root.parseArduinoCode(source); }
    catch (error) { return unavailable(state,mode,'Ошибка разбора INO: '+error.message); }
    state=state||parsed;
    const controls=new Set([...controllers(state),...controllers(parsed)]);
    let analysis;
    try { analysis=root.ino2ubiSyntax.withTree(source,tree=>collect(tree,source,parsed)); }
    catch (error) { return unavailable(state,mode,'Не удалось проанализировать C++: '+error.message); }
    if (!analysis) return unavailable(state,mode,'Синтаксическое дерево C++ недоступно или содержит ошибки.');
    const {symbols,proof}=analysis;
    const editedFunctions=Object.keys(state.functions||{}).length!==Object.keys(parsed.functions).length||
      Object.entries(state.functions||{}).some(([key,fn])=>
        parsed.functions[key]?.body!==fn.body||parsed.functions[key]?.params!==fn.params);
    const changedDefines=JSON.stringify(state.defines)!==JSON.stringify(parsed.defines);
    const changedDeclarations=['global_declarations_raw','static_declarations','extra_declarations','declaration_order'].some(key=>JSON.stringify(state[key])!==JSON.stringify(parsed[key]));
    const groups=state.visibilityGroups||[];
    const conditionalNames=new Set(groups.flatMap(g=>[g.input,g.valueParameter,...(g.inputs||[]),...(g.outputs||[]),...(g.parameters||[])]));
    const extraCode=[...(state.codeParts||[]).map(p=>p.source||p.code||p.text||''),
      ...groups.map(g=>g.source||''),...Object.values(state.commonCode||{}).filter(v=>typeof v==='string')];
    const extraNames=new Set(extraCode.flatMap(code=>cppTokens(code).map(token=>token.text)));
    const changedSource=changedDefines||changedDeclarations||editedFunctions||Boolean(state.nativeMainFragments?.length);
    for (const s of symbols) {
      const {name,type,scope,storage,constant,uses,reads,writes}=s;
      const info=scope==='global'?own(state.variables,name):null;
      const original=scope==='global'?own(parsed.variables,name):null;
      s.role=info?.role||'variable';
      s.controlsGeneration=scope==='global'&&controls.has(name);
      s.conditional=Boolean(info?.condition||original?.condition||conditionalNames.has(name));
      s.persistent=storage==='global'||storage==='static';
      s.stateful=s.persistent&&writes>0&&reads>0;
      s.possibleIndirectWrite=uses.some(u=>u.alias);
      s.sections=[...new Set(uses.map(u=>u.section))];
      s.categories={};
      if (proof.has(name)) s.parameterDefault=proof.get(name).default;
      const common=[];
      if (!['setup','loop'].every(name=>parsed.entry_points.includes(name)))
        common.push('Для экспорта Arduino нужны обе функции setup() и loop().');
      const rawConstant=scope==='global'&&constant&&!original&&proof.get(name)?.origin==='constant';
      const supported=scalar(type)&&s.shape.every(t=>t==='init_declarator');
      if (scope!=='global') common.push('Локальная переменная, аргумент или член объекта имеет собственную область видимости.');
      if (!supported||(!rawConstant&&(!original||!info))) common.push('Объявление не является поддерживаемой скалярной переменной редактора FLProg.');
      if (s.qualifiers.some(q=>['volatile','extern','thread_local'].includes(q)||(q==='static'&&!rawConstant))) common.push('Специальный класс хранения или volatile должен быть сохранён.');
      if (info&&original&&(info.type!==original.type||info.default!==original.default||info.qualifiers!==original.qualifiers)) common.push('Тип, начальное значение или квалификаторы в проекте отличаются от INO.');
      if (changedSource||state.nativeOutputBindings?.some(b=>b.name===name)||extraNames.has(name)) common.push('Есть дополнительные или изменённые фрагменты кода, требующие отдельного анализа.');
      if (uses.some(u=>u.section==='declaration')) common.push('Использование в глобальном объявлении или инициализаторе.');
      common.push(...s.uncertainties);
      for (const role of roles) {
        const reasons=role==='variable'?[]:[...common];
        if (role!=='parameter'&&s.controlsGeneration) reasons.push('Управляющий параметр условий генерации/visible: должен оставаться параметром.');
        if (mode==='basic'&&(s.conditional||s.controlsGeneration)) reasons.push('Code Basic не переносит условия генерации Professional.');
        if (role==='variable') {
          if (s.role!=='variable') {
            reasons.push(...common);
            if (['input','parameter'].includes(s.role)&&info?.default&&!safeInitializer(name,type,info.default))
              reasons.push('Нельзя восстановить исходное начальное значение внутренней переменной.');
          }
        } else if (role==='parameter') {
          if (writes) reasons.push('Алгоритм записывает значение, параметр FLProg подставляется как выражение.');
          if (!proof.has(name)) reasons.push('Не доказана безопасная подстановка параметра с исходным типом и начальным значением.');
          if (type==='char'&&mode==='professional'&&proof.has(name)&&!(Number(proof.get(name).default)>=32&&Number(proof.get(name).default)<=126)) reasons.push('CharDataType Professional поддерживает подтверждённые печатные символы ASCII 32–126.');
          if (mode==='basic'&&rawConstant) reasons.push('Преобразование необработанного объявления константы доказано только для Professional.');
          if (mode==='basic'&&type==='char'&&/^\s*'/.test(info?.default||'')) reasons.push('Basic требует числовое значение char.');
        } else {
          if (role==='input' && info?.default && !safeInitializer(name,type,info.default)) reasons.push('Начальный инициализатор нельзя удалить без доказательства его безопасности.');
          if (role==='output' && info?.default && !/^(?:false|[+-]?0+(?:\.0+)?[uUlLfF]*)$/.test(String(info.default).trim())) reasons.push('Начальное значение выхода не сохраняется при создании контакта.');
          if (constant) reasons.push('Константа требует сохранения квалификатора и значения.');
          if (['double','uint16_t'].includes(type)) reasons.push('Нет подтверждения эквивалентного типа контакта FLProg.');
          if (role==='input'&&type==='String'&&!proof.has(name)) reasons.push('Использование String через входной контакт требует подтверждения безопасной подстановки.');
          if (uses.some(u=>u.section!=='loop')) reasons.push('Контакт используется вне loop(): доступность значения в setup() или функции не доказана.');
          if (role==='input'&&(writes||!reads)) reasons.push(writes?'Вход не может быть целью записи алгоритма.':'Нет чтения значения входа.');
          if (role==='output'&&(reads||!writes)) reasons.push(reads?'Чтение выхода может зависеть от сохранённого состояния или выражения контакта.':'Нет записи значения выхода.');
          if (s.stateful) reasons.push('Необходимо сохранение внутреннего состояния между циклами.');
        }
        if (s.conditional&&role!==s.role) reasons.push('Смена категории условного объекта требует проверки условий генерации.');
        const effects=[];
        if (role!==s.role&&['input','parameter'].includes(s.role)) effects.push('Изменится внешний источник значения.');
        if (role==='input'&&s.role!==role) effects.push('Значение будет поступать из входного контакта.');
        if (role==='output'&&s.role!==role) effects.push('Записи алгоритма будут направлены в выходной контакт.');
        if (role==='parameter'&&s.role!==role) effects.push('Значение будет подставляться из настроек блока.');
        s.categories[role]={allowed:reasons.length===0,reasons:[...new Set(reasons)],effects};
      }
    }
    for (const [name,info] of Object.entries(state.variables||{})) if (!symbols.some(s=>s.scope==='global'&&s.name===name))
      symbols.push({name,type:info.type,role:info.role,scope:'global',reads:null,writes:null,uncertainties:['Нет однозначного объявления в синтаксическом дереве.'],categories:Object.fromEntries(roles.map(role=>[role,{allowed:false,reasons:['Нет однозначного объявления в синтаксическом дереве.']}]))});
    // Macros do not have C++ variable storage, but may be existing generation selectors.
    const definitions=(state.defines||[]).map(info=>{
      const candidate=proof.get(info.name), original=parsed.defines.find(d=>d.name===info.name);
      const controlsGeneration=controls.has(info.name);
      const reasons=[];
      if (candidate?.origin!=='define') reasons.push('Не доказана безопасная подстановка макроса как параметра.');
      if (!original||info.value!==original.value||info.type!==original.type) reasons.push('Определение макроса отличается от INO.');
      if (mode==='basic'&&(controlsGeneration||info.condition||conditionalNames.has(info.name))) reasons.push('Code Basic не переносит условия генерации Professional.');
      if (!['setup','loop'].every(name=>parsed.entry_points.includes(name))) reasons.push('Для экспорта Arduino нужны обе функции setup() и loop().');
      const categories=Object.fromEntries(roles.map(role=>[role,role==='parameter'
        ?{allowed:reasons.length===0,reasons}
        :{allowed:false,reasons:['Макрос не является адресуемой C++ переменной.']} ]));
      return {name:info.name,type:info.type||candidate?.type,role:info.role,scope:'macro',controlsGeneration,
        conditional:Boolean(info.condition||conditionalNames.has(info.name)),parameterDefault:candidate?.default,categories};
    });
    return {mode,complete:!changedSource&&!extraCode.some(Boolean)&&symbols.every(s=>s.uncertainties.length===0),
      variables:symbols,definitions};
  }
  // Use the existing C++ tree for exact declaration boundaries. Separate scalar
  // declarators when a role marker would otherwise apply to the whole statement.
  function declarationLine(source,name) {
    const parsed=root.parseArduinoCode(source), info=own(parsed.variables,name);
    if (!info) throw new Error('Исходное скалярное объявление отсутствует.');
    const plan=root.ino2ubiSyntax.withTree(source,tree=>{
      const node=tree.namedChildren.find(child=>child.type==='declaration'&&child.startIndex===info.position);
      if (!node) return null;
      const children=node.childrenForFieldName('declarator');
      const items=children.map(child=>{
        const id=declarator(child).node;
        return {name:id?.text,start:child.startIndex,end:child.endIndex,identifierEnd:id?.endIndex};
      });
      if (!items.some(item=>item.name===name)||items.some(item=>!own(parsed.variables,item.name))) return null;
      return {start:node.startIndex,end:node.endIndex,items,prefix:source.slice(node.startIndex,items[0].start)};
    });
    if (!plan) throw new Error('Не удалось подтвердить границы исходного объявления.');
    if (/\r|\n/.test(source.slice(plan.start,plan.end)))
      throw new Error('Многострочное объявление требуется предварительно разделить в INO.');
    let lineEnd=source.indexOf('\n',plan.end);
    if (lineEnd<0) lineEnd=source.length;
    if (source[lineEnd-1]==='\r') lineEnd--;
    const tail=source.slice(plan.end,lineEnd);
    const comment=/^\s*(\/\/[^\r\n]*)$/.exec(tail)?.[1]||'';
    const startLine=source.lastIndexOf('\n',plan.start-1)+1;
    const before=source.slice(startLine,plan.start);
    const indent=before.match(/^\s*/)[0];
    for (let i=1;i<plan.items.length;i++) if (!/^\s*,\s*$/.test(source.slice(plan.items[i-1].end,plan.items[i].start)))
      throw new Error('Между объявлениями есть комментарий или неподдерживаемая конструкция. Разделите их в INO.');
    return {...plan,info,comment,indent,statementEnd:plan.end,startsMidline:Boolean(before.trim()),
      endsMidline:Boolean(tail.trim()&&!comment),end:comment?lineEnd:plan.end};
  }

  function literalDefault(name,type,value) {
    if (value==null||String(value).trim()==='') return type==='String'?'""':'0';
    let raw=String(value).trim();
    if (type==='String'&&!/^"[\s\S]*"$/.test(raw)) raw=JSON.stringify(raw);
    if (root.ino2ubiProfessional.normalizeRoleDefault(name,type,raw)===null)
      throw new Error('Начальное значение «'+name+'» должно быть безопасным литералом исходного типа.');
    return raw;
  }

  function rewriteDeclaration(source,name,{role,alias,defaultValue,description,dropVisibility=false}={}) {
    const plan=declarationLine(source,name), {start,end,items,prefix,comment,indent,info}=plan;
    let extra='';
    if (role!==undefined&&comment&&!/^\/\/\s*(?:in|input|out|output|par|parameter|variable)\b/i.test(comment))
      extra=comment+'\n'+indent;
    const lines=items.map((item,index)=>{
      let text=source.slice(item.start,item.end), annotation=comment;
      if (item.name===name) {
        if (defaultValue!==undefined) {
          const initializer=literalDefault(name,info.type,defaultValue);
          if (/\/\*|\/\//.test(source.slice(item.identifierEnd,item.end)))
            throw new Error('Инициализатор содержит комментарий. Измените значение непосредственно в INO.');
          text=source.slice(item.start,item.identifierEnd)+' = '+initializer;
        }
        if (role!==undefined) {
          const marker={input:'in',output:'out',parameter:'par',variable:'variable'}[role];
          if (!marker) throw new Error('Неизвестная категория переменной.');
          annotation='// '+marker+(role==='variable'?'':': '+(alias??name));
          if (description&&role==='parameter') annotation+=' | description: '+description;
          if (info.condition?.startsWith('visible: ')&&!dropVisibility) {
            if (role==='variable') throw new Error('Внутренняя переменная не поддерживает visible:.');
            annotation+=' | '+info.condition;
          }
        }
      }
      const ending=index===items.length-1?source.slice(item.end,plan.statementEnd):';';
      return prefix+text+ending+(annotation?' '+annotation:'');
    });
    const rewritten=source.slice(0,start)+(plan.startsMidline?'\n'+indent:'')+extra+lines.join('\n'+indent)+
      (plan.endsMidline?'\n'+indent:'')+source.slice(end);
    const before=root.parseArduinoCode(source), after=root.parseArduinoCode(rewritten);
    for (const [key,original] of Object.entries(before.variables)) {
      if (key===name) continue;
      const next=own(after.variables,key);
      if (!next||['role','type','default','qualifiers','alias','condition'].some(field=>next[field]!==original[field]))
        throw new Error('Изменение затрагивает соседнее объявление «'+key+'». Разделите объявления в INO.');
    }
    return rewritten;
  }

  // Remove only the source annotations selected by the user. Never modify
  // executable code or unrelated interface/condition entries.
  function detachVisibleConditions(source,conditions) {
    const before=root.parseArduinoCode(source);
    const selected=new Set(conditions);
    const entries=[...Object.entries(before.variables),...before.defines.map(info=>[info.name,info])];
    const affected=entries.filter(([,info])=>selected.has(info.condition));
    const edits=new Map();
    const comments=Array.from(root.cppLexemes(source)).filter(token=>token.kind==='line');
    for (const [name,info] of affected) {
      const endLine=source.indexOf('\n',info.position);
      const end=endLine<0?source.length:endLine;
      const token=comments.find(t=>t.pos>=info.position&&t.pos<end&&/\|\s*visible\s*:/i.test(t.text));
      if (!token) throw new Error('Не найдена аннотация visible: '+name);
      const value=token.text.replace(/\s*\|\s*visible\s*:[\s\S]*?(?=\s*\|\s*(?:description|choices)\s*:|$)/i,'');
      if (value===token.text) throw new Error('Не удалось снять visible: '+name);
      edits.set(token.pos,{start:token.pos,end:token.pos+token.text.length,value});
    }
    if (!affected.length) throw new Error('Не найдены зависимые объявления visible:.');
    for (const edit of [...edits.values()].sort((a,b)=>b.start-a.start))
      source=source.slice(0,edit.start)+edit.value+source.slice(edit.end);
    const after=root.parseArduinoCode(source);
    const next=new Map([...Object.entries(after.variables),...after.defines.map(info=>[info.name,info])]);
    for (const [name,info] of entries) {
      const item=next.get(name);
      if (!item||['role','type','default','value','qualifiers','alias','description','choices'].some(field=>JSON.stringify(info[field])!==JSON.stringify(item[field]))||
          (selected.has(info.condition)?Boolean(item.condition):item.condition!==info.condition))
        throw new Error('Снятие видимости затрагивает другое свойство '+name);
    }
    return source;
  }

  // Older projects and native contacts may store a literal default in state rather
  // than in INO. Analyse the exact effective initializer, never an arbitrary edit.
  function analyzeEditable(source,state,name,{mode='professional',completeNative=false,manualNative=false}={}) {
    let effective=source, view=state;
    const original=root.parseArduinoCode(source), info=own(state.variables,name), base=own(original.variables,name);
    if (completeNative) { view={...state}; delete view.nativeMainFragments; }
    if (info&&base&&info.type===base.type&&info.qualifiers===base.qualifiers&&info.default!==base.default) {
      const structural=['global_declarations_raw','static_declarations','extra_declarations','declaration_order'];
      if (structural.every(key=>JSON.stringify(state[key])===JSON.stringify(original[key]))) {
        if (info.default==null&&base.default==null) view={...view,variables:{...view.variables,[name]:{...info,default:base.default}}};
        else if (['input','parameter'].includes(info.role)&&info.default!=null&&
            (!base.default||safeInitializer(name,base.type,base.default))) {
          effective=rewriteDeclaration(source,name,{defaultValue:info.default});
          const fresh=root.parseArduinoCode(effective);
          view={...view,...Object.fromEntries(structural.map(key=>[key,fresh[key]])),
            ...(JSON.stringify(state.defines)===JSON.stringify(original.defines)&&{defines:fresh.defines}),
            variables:{...view.variables,[name]:{...info,default:fresh.variables[name].default}}};
        }
      }
    }
    const result=analyze(effective,{state:view,mode});
    const entry=result.variables.find(item=>item.scope==='global'&&item.name===name);
    const restrictions=[];
    if (info?.role==='parameter'&&info.scope&&info.scope!=='instance')
      restrictions.push('Параметр имеет общую область действия; перенос может изменить значения других экземпляров.');
    if (info?.isInsertWithoutBrackets)
      restrictions.push('Параметр подставляет исходный C++ без кавычек; безопасность другой категории не подтверждена.');
    if (info?.conditionType&&info.conditionType!=='none')
      restrictions.push('Категория условного элемента должна сохранять нативную видимость.');
    if (entry&&restrictions.length) for (const role of roles) if (role!==info.role) {
      entry.categories[role].allowed=false;
      entry.categories[role].reasons=[...new Set([...entry.categories[role].reasons,...restrictions])];
    }
    if (manualNative && entry && ['input','parameter'].includes(info?.role)) {
      // A native contact already has a known scalar data type. The user
      // supplies its literal default at save time. Failure to infer a
      // candidate automatically is not evidence of a broken transformation.
      const category=entry.categories.parameter;
      const advisory=category.reasons.filter(reason=>reason==='Не доказана безопасная подстановка параметра с исходным типом и начальным значением.');
      const reasons=category.reasons.filter(reason=>!advisory.includes(reason));
      entry.categories.parameter={...category,allowed:reasons.length===0,reasons,advice:advisory};
    }
    return {source:effective,view,result};
  }
  root.ino2ubiVariableRoles={analyze,analyzeEditable,rewriteDeclaration,declarationLine,literalDefault,detachVisibleConditions};
})(window);
