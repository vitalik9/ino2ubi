/* Read-only candidate analysis for Arduino -> Code Professional. */
(function(root) {
  'use strict';
  const parameterTypes=new Set(['bool','boolean','char','byte','int','int16_t','uint16_t','uint8_t',
    'long','int32_t','uint32_t','unsigned long','float','double','String']);
  const scalarTypes=new Set([...Array.from(parameterTypes).filter(type=>type!=='String'),'short','unsigned short','unsigned int','signed int','unsigned char',
    'signed char','int8_t','long long','unsigned long long','size_t']);
  const integer=/^([+-]?(?:0[xX][0-9a-fA-F]+|0[bB][01]+|0[0-7]*|[1-9]\d*))([uUlL]*)$/;
  const fraction=/^[+-]?(?:\d+\.\d*|\.\d+|\d+(?=[eE]))(?:[eE][+-]?\d+)?[fF]?$/;
  const character=/^'(?:(?!['\\])[ -~]|\\(?:[abfnrtv\\'"?]|x[0-9a-fA-F]{1,2}|[0-7]{1,3}))'$/;
  const stringLiteral=/^"(?![^"\r\n]*\?\?[=\/'()!<>-])[^"\\\u0000-\u001f\u007f\uD800-\uDFFF\uFFFE\uFFFF]*"$/u;
  const identifier=/^[A-Za-z_]\w*$/;
  const normalizeType=type=>String(type||'').replace(/\b(?:const|volatile)\b/g,'').trim().replace(/\s+/g,' ');
  const boolean=type=>type==='bool'||type==='boolean';
  const valueType=type=>scalarTypes.has(type)||type==='String';
  const stringTypeDeclaration=/\b(?:class|struct|union|enum)\s+String\b|\busing\s+(?:namespace\b|[^;{}]*\bString\b)|\btypedef\b[^;{}]*\bString\b/;

  function literalType(value) {
    if (stringLiteral.test(value)) return 'String';
    if (/^(?:true|false)$/.test(value)) return 'bool';
    if (character.test(value)) return 'char';
    if (fraction.test(value)) return /f$/i.test(value)?'float':'double';
    const m=integer.exec(value);
    if (!m) return null;
    if (/^(?:ul|lu)$/i.test(m[2])) return 'unsigned long';
    if (/^l$/i.test(m[2])) return 'long';
    return !m[2]?'int':null;
  }
  function normalizedDefault(name,type,value) {
    const literal=literalType(value)||(integer.test(value)?'integer':null);
    if (type==='String') {
      if (literal!=='String') return null;
      const text=root.ino2ubiProfessional.validateParameterDefault(name,{type,default:value});
      return root.ino2ubiProfessional.validateParameterDefault(name,{type,default:text})===text?text:null;
    }
    if (literal==='String') return null;
    if (!literal || (literal==='char' && type!=='char') ||
        /^-(?:0[xX][\da-fA-F]+|0[bB][01]+|\d+)[lL]*[uU]/.test(value) ||
        (['double','float'].includes(literal) && !['float','double'].includes(type))) return null;
    try {
      const initial=root.ino2ubiProfessional.validateParameterDefault(name,{type,default:value});
      const numeric=Number(initial);
      // Keep Arduino's narrower boards and FLProg's Float field in range.
      if (type==='int' && (numeric< -32768 || numeric>32767)) return null;
      if (type==='char' && (numeric<0 || numeric>127)) return null;
      if (type==='float' && (!Number.isFinite(Math.fround(numeric)) || numeric && !Math.fround(numeric))) return null;
      if (type==='double' && !Object.is(Math.fround(numeric),numeric)) return null;
      return initial;
    } catch (_) { return null; }
  }

  function wordHint(name,type) {
    const words=name.replace(/([A-Z]+)([A-Z][a-z])/g,'$1 $2').replace(/([a-z0-9])([A-Z])/g,'$1 $2').toLowerCase();
    const parts=new Set(words.split(/[^a-z]+/));
    const includes=list=>list.some(word=>parts.has(word));
    if (includes(['pin','pins','gpio','uart','serial','rx','tx','sda','scl','mosi','miso','sclk','irq','isr','spi',
      'baud','bus','address','channel','port','input','output','contact','i2c','pwm'])) return 'hardware';
    if (includes(['period','interval','timeout','delay','duration','debounce'])) return 'timing';
    if (includes(['gain','factor','scale','multiplier','offset','sensitivity'])) return 'calibration';
    if (includes(['threshold','limit','minimum','maximum','min','max','target','deadband','hysteresis','retries'])) return 'threshold';
    if (includes(['enable','enabled','disable','disabled','debug','verbose','flag'])) return 'flag';
    if (includes(['mode','speed','level','brightness','volume','default','step','duty']) ||
        (type==='String' && includes(['text','label','title','message','caption','host','hostname','topic','prefix',
          'suffix','name','profile','format']))) return 'setting';
    return null;
  }

  function globalSymbols(source,parsed,directives) {
    const masked=maskCppDirectives(maskComments(parsed.global_declarations_raw),directives);
    const globals=new Map();
    const positions=new Set(parsed.declaration_order.map(d=>d.position));
    for (const [statement,offset] of splitStatements(masked)) {
      const start=masked.indexOf(statement,offset);
      if (!positions.has(start)) continue;
      const match=statement.match(/^([\w\s]+?)\b([A-Za-z_]\w*\s*(?:[={,][\s\S]*)?)$/);
      if (!match) continue;
      const [,prefix,declarators]=match;
      const qualifiers=prefix.match(/\b(?:const|static|constexpr|volatile)\b/g)||[];
      const type=prefix.replace(/\b(?:const|static|constexpr|volatile)\b/g,'').trim().replace(/\s+/g,' ');
      if (!valueType(type)) continue;
      let annotation='';
      const lineStart=source.lastIndexOf('\n',start-1)+1;
      const nextLine=source.indexOf('\n',start);
      const line=source.slice(lineStart,nextLine<0?source.length:nextLine);
      maskComments(line,index=>{annotation=line.slice(index);});
      const end=masked.indexOf(';',start+statement.length)+1;
      const endLine=source.indexOf('\n',end);
      const tail=end?source.slice(end,endLine<0?source.length:endLine).match(/^[\t ]*(\/\/[^\r\n]*)/)?.[1]:null;
      let cursor=prefix.length;
      const parts=splitFunctionParameters(declarators);
      for (const declaration of parts) {
        const at=statement.indexOf(declaration,cursor);
        cursor=at+declaration.length;
        const scalar=declaration.match(/^([A-Za-z_]\w*)\s*(?:=\s*([\s\S]+)|\{\s*([^{}]+)\s*\})?$/);
        if (!scalar) continue;
        const [,name,assigned,braced]=scalar;
        // Multiple visible declarations of a name make its C++ binding uncertain.
        if (globals.has(name)) { globals.set(name,null); continue; }
        globals.set(name,{name,type,qualifiers,position:start+at,start,end,
          sourceValue:(assigned??braced)?.trim(),annotation,propertiesComment:parts.length===1?tail:null});
      }
    }
    return globals;
  }

  function candidateDeclarations(source,parsed,state,globals,directives,roleAnalysis=false) {
    const found=new Map();
    function add(decl,origin) {
      const {name,type,sourceValue}=decl;
      const hint=wordHint(name,type);
      if (!parameterTypes.has(type) || !sourceValue || (!roleAnalysis && hint==='hardware')) return;
      const initial=normalizedDefault(name,type,sourceValue);
      if (initial===null || (origin==='define' && ((type==='int' && Math.abs(Number(initial))>32767) ||
          (type==='long' && initial==='-2147483648')))) return;
      found.set(name,{...decl,origin,hint,default:initial,used:[],units:new Set(),blocked:false});
    }
    for (const decl of globals.values()) {
      if (!decl) continue;
      const current=state.variables?.[decl.name], original=parsed.variables[decl.name];
      if ((!roleAnalysis && ((current && current.role!=='variable') || (original && original.role!=='variable') ||
          /^\/\/\s*(?:in|out|input|output|par|parameter)\b/i.test(decl.annotation))) ||
          decl.qualifiers.includes('volatile')) continue;
      const constant=decl.qualifiers.includes('const')||decl.qualifiers.includes('constexpr');
      if (!constant && (decl.qualifiers.length || !original)) continue;
      // A scalar with static storage and no explicit initializer is zero-initialized.
      const implicitZero=roleAnalysis && !constant && !decl.sourceValue && decl.type!=='String';
      add(implicitZero?{...decl,sourceValue:'0'}:decl,constant?'constant':'variable');
    }
    const currentDefines=new Map((state.defines||[]).map(d=>[d.name,d]));
    const parsedDefines=new Map(parsed.defines.map(d=>[d.position,d]));
    for (const directive of directives) {
      const def=parsedDefines.get(directive.position);
      if (!def || directive.multiline || (!roleAnalysis && (def.role!=='global' ||
          (currentDefines.has(def.name) && currentDefines.get(def.name).role!=='global'))) ||
          globals.has(def.name) || found.has(def.name)) continue;
      const macro=cppMacroDefinition(directive.raw);
      if (!macro || macro.parameters) continue;
      const type=literalType(macro.value);
      if (!type) continue;
      const position=cppTokens(source.slice(directive.position,directive.end))[2]?.pos;
      if (position===undefined) continue;
      let annotation='';
      maskComments(directive.source,index=>{ if (!annotation) annotation=directive.source.slice(index); });
      add({name:def.name,type,position:directive.position+position,start:directive.position,end:directive.end,
        sourceValue:macro.value,qualifiers:[],propertiesComment:annotation},'define');
    }
    return found;
  }

  function scalarHelpers(functions,globalTokens,roleAnalysis=false) {
    const byName=new Map();
    const globalCalls=new Set(globalTokens.filter((_,i)=>globalTokens[i+1]?.text==='(').map(t=>t.text));
    for (const fn of Object.values(functions)) {
      const result=normalizeType(roleAnalysis?fn.return_type.replace(/^(?:(?:static|inline)\s+)+/,''):fn.return_type);
      const params=fn.parsed_params.map(p=>normalizeType(p.type));
      const arity=/^(?:void)?$/.test(fn.params.trim())?0:splitFunctionParameters(fn.params).length;
      const eligible=result==='void'||valueType(result);
      const known=!byName.has(fn.name) && !globalCalls.has(fn.name) &&
        eligible && params.length===arity && params.every(valueType);
      byName.set(fn.name,known?{params,result}:null);
    }
    return byName;
  }

  function groups(tokens) {
    const opening=new Map([['(',')'],['[',']'],['{','}']]);
    const pairs=new Map(), stack=[], level=[];
    let nested=0;
    for (let i=0;i<tokens.length;i++) {
      const t=tokens[i].text;
      level[i]=nested;
      if (opening.has(t)) {
        stack.push(i);
        if (t!=='{') nested++;
      } else if (t===')'||t===']'||t==='}') {
        const open=stack.pop();
        if (t!==opening.get(tokens[open]?.text)) return null;
        pairs.set(open,i);
        if (t!=='}') nested--;
      }
    }
    return stack.length?null:{pairs,level};
  }

  function safeBodyUses(body,fn,globals,candidates,helpers,macroNames) {
    const directives=cppDirectives(body);
    const tokens=cppTokens(maskCppDirectives(body,directives));
    const formal=new Map(fn.parsed_params.map(p=>[p.name,normalizeType(p.type)]));
    const watched=new Set([...globals.keys(),...candidates.keys()]);
    const locals=cppLocalBindings(body,watched,new Set(formal.keys()));
    const text=i=>tokens[i]?.text||'';
    const access=i=>cppNameAccess(tokens,i,locals.isValueName);
    const codeOnly=maskNonCode(body);
    const ordinaryString=!stringTypeDeclaration.test(codeOnly);
    function valueAt(i) {
      if (!identifier.test(text(i)) || access(i)==='member') return null;
      const binding=access(i)==='plain' && locals.binding(text(i),tokens[i].pos);
      const candidate=candidates.get(text(i));
      const type=binding ? (binding.at===undefined?formal.get(text(i)):binding.scalar?.type)
        : (candidate?.type||globals.get(text(i))?.type);
      if (!valueType(type) || type.split(' ').some(t=>macroNames.has(t)) ||
          (macroNames.has(text(i)) && (binding || candidate?.origin!=='define'))) return null;
      if (type!=='String') return 'scalar';
      if (!ordinaryString) return null;
      return !binding && candidate?.origin==='define'?'macroString':'String';
    }
    const safe=new Map();
    const grouped=groups(tokens);
    if (!grouped) return {tokens,locals,directives,safe};
    const {pairs,level}=grouped;
    const blockedHelpers=new Set();
    const hasLocalImport=/\busing\s+(?![A-Za-z_]\w*\s*=)/.test(codeOnly);
    // The scope scanner does not bind block-scope function prototypes.
    for (let i=0;i<tokens.length;i++) {
      const name=text(i), previous=text(i-1), close=pairs.get(i+1);
      if (helpers.has(name) && text(i+1)==='(' && text(close+1)===';' &&
          ((identifier.test(previous) && !['return','else'].includes(previous)) || previous===','))
        blockedHelpers.add(name);
    }
    const comparison=new Set(['==','!=','<','>','<=','>=']);
    const precedence=new Map();
    ['||','&&','|','^','&','== !=','< > <= >=','<< >>','+ -','* / %']
      .forEach((ops,p)=>ops.split(' ').forEach(op=>precedence.set(op,p+1)));
    const compound=new Set(['+','-','*','/','%','&','|','^']);
    function operatorAt(i) {
      const op=text(i);
      if (tokens[i] && tokens[i+1]?.pos===tokens[i].pos+op.length && precedence.has(op+text(i+1)))
        return op+text(i+1);
      return op;
    }
    function segments(first,end,delimiter) {
      const result=[];
      for (let i=first;i<end;i++) {
        if (pairs.has(i)) i=pairs.get(i);
        else if (text(i)===delimiter) { result.push([first,i]); first=i+1; }
      }
      if (first<end) result.push([first,end]);
      return result;
    }
    function examine(start,end,kind,expected='scalar') {
      if (end===undefined || start>=end) return;
      const uses=new Set(), compared=new Set(), units=new Map();
      const stringValue=t=>['String','literalString','macroString'].includes(t);
      const accepts=(target,type)=>target==='String'?ordinaryString&&stringValue(type):target==='any'?Boolean(type):type==='scalar';
      function atom(i,last) {
        const start=i;
        const unary=['!','+','-','~'];
        while (i<last && unary.includes(text(i))) i++;
        if (i>=last) return null;
        const operand=i;
        let type, symbol;
        const literal=literalType(text(i));
        if (text(i)==='(' && pairs.get(i)<last) {
          const close=pairs.get(i);
          type=whole(i+1,close);
          i=close+1;
        } else if (literal) {
          type=literal==='String'?'literalString':'scalar';
          i++;
        } else {
          if (text(i)==='::') i++;
          if (i>=last) return null;
          const name=text(i);
          const helper=name==='String' && ordinaryString && !globals.has(name)
            ? {params:['String'],result:'String'} :
            (!blockedHelpers.has(name) && (!hasLocalImport || access(i)==='global') ? helpers.get(name) : null);
          if (helper && text(i+1)==='(' && pairs.get(i+1)<last && !macroNames.has(name) &&
              access(i)!=='member' && (access(i)==='global'||!locals.binding(name,tokens[i].pos))) {
            const close=pairs.get(i+1), args=segments(i+2,close,',');
            if (args.length!==helper.params.length || !args.every(([a,b],j)=>accepts(helper.params[j],whole(a,b)))) return null;
            if (helper.unit && args[0][1]===args[0][0]+1) units.set(args[0][0],helper.unit);
            type=helper.result==='void'||helper.result==='String'?helper.result:'scalar';
            i=close+1;
          } else {
            type=valueAt(i);
            if (candidates.has(name)) { uses.add(i); symbol=i; }
            i++;
          }
        }
        if (type==='String' && text(i)==='.' && text(i+2)==='(' && pairs.get(i+2)<last &&
            !macroNames.has(text(i+1))) {
          const method=text(i+1), close=pairs.get(i+2);
          const simple=['length','isEmpty'].includes(method) && close===i+3;
          const equals=method==='equals' && ['String','literalString'].includes(whole(i+3,close));
          if (!simple && !equals) return null;
          if (equals && symbol!==undefined) compared.add(symbol);
          type='scalar';
          i=close+1;
        }
        return type && (operand===start || type==='scalar') ? {type,end:i,symbol} : null;
      }
      function expression(start,last,min=0) {
        let left=atom(start,last);
        if (!left) return null;
        let i=left.end;
        while (i<last) {
          const operator=operatorAt(i), p=precedence.get(operator);
          if (!p || p<min) break;
          i+=operator.length>1 && operator!==text(i)?2:1;
          const right=expression(i,last,p+1);
          if (!right) return null;
          if (!(left.type==='scalar' && right.type==='scalar')) {
            if (!['==','!='].includes(operator) || left.type!=='String' ||
                !['String','literalString'].includes(right.type)) return null;
            if (left.symbol!==undefined) compared.add(left.symbol);
            if (right.symbol!==undefined) compared.add(right.symbol);
          }
          i=right.end;
          left={type:'scalar',end:i};
        }
        if (min===0 && i<last && text(i)==='?') {
          if (left.type!=='scalar') return null;
          const yes=expression(i+1,last);
          if (!yes || yes.end>=last || text(yes.end)!==':') return null;
          const no=expression(yes.end+1,last);
          if (!no || yes.type!==no.type || !['scalar','String'].includes(yes.type)) return null;
          left={type:yes.type,end:no.end};
        }
        return left;
      }
      function whole(first,last) {
        if (first>=last) return null;
        const result=expression(first,last);
        return result?.end===last?result.type:null;
      }
      if (accepts(expected,whole(start,end))) {
        for (const i of uses) {
          const left=text(i-1)==='::'?i-2:i-1;
          const before=operatorAt(left-1).length>text(left-1).length?operatorAt(left-1):text(left);
          const after=operatorAt(i+1);
          safe.set(tokens[i].pos,{kind,comparison:compared.has(i)||comparison.has(before)||comparison.has(after),
            factor:['*','/'].includes(before)||['*','/'].includes(after)});
          if (units.has(i)) safe.get(tokens[i].pos).unit=units.get(i);
        }
      }
    }
    function statementEnd(start) {
      for (let i=start;i<tokens.length;i++) {
        if (text(i)===';') return i;
        if (text(i)==='{'||text(i)==='}') return undefined;
        if (pairs.has(i)) i=pairs.get(i);
      }
      return undefined;
    }
    for (let i=0;i<tokens.length;i++) {
      const key=text(i), prev=text(i-1);
      if (level[i]===0 && ['if','while','switch','for'].includes(key) && text(i+1)==='(' && pairs.has(i+1)) {
        if (key==='for') {
          const parts=segments(i+2,pairs.get(i+1),';');
          if (parts.length>=2) examine(...parts[1],'condition');
        } else examine(i+2,pairs.get(i+1),'condition');
      } else if (level[i]===0 && key==='return' && valueType(normalizeType(fn.return_type))) {
        examine(i+1,statementEnd(i+1),'return',normalizeType(fn.return_type));
      } else if (level[i]===0 && key==='=' && text(i+1)!=='=' && !['=','!','<','>','|'].includes(prev)) {
        const lhs=i-(compound.has(prev)?2:1);
        const lhsType=valueAt(lhs);
        if (!lhsType || candidates.get(text(lhs))?.origin==='define' ||
            (lhsType==='String' && compound.has(prev))) continue;
        const at=tokens[lhs].pos;
        const binding=locals.binding(text(lhs),at);
        if (binding?.at===at) {
          if (!binding.scalar?.editableInitializer) continue;
        } else if (access(lhs)!=='global' && !['',';','{','}',':','else',')'].includes(text(lhs-1))) continue;
        examine(i+1,statementEnd(i+1),'assignment',lhsType);
      } else if (level[i]===0 && helpers.has(key) && ['',';','{','}',':','else',')'].includes(prev)) {
        const end=statementEnd(i);
        if (text(i+1)==='(' && pairs.get(i+1)===end-1) examine(i,end,'argument','any');
      }
    }
    return {tokens,locals,directives,safe};
  }

  const canSelect=type=>Boolean(root.ino2ubiProfessional.parameterEditorOptions({type}).forms.select);
  // Preserve the existing recommendation for short byte choice lists.
  const byteChoiceTypes=new Set(['byte','uint8_t']);
  const propertyKeys='choices|description|species|form|units?|minimumValue|maximumValue|min|max';
  const propertyStart=new RegExp('^('+propertyKeys+')\\s*:\\s*(.*)$','i');
  const propertyDivider=new RegExp('\\s+\\|\\s+(?=(?:'+propertyKeys+')\\s*:)','i');

  function sourceProperties(comment) {
    const properties=new Map();
    const aliases={form:'species',units:'unit',min:'minimumvalue',max:'maximumvalue'};
    for (const fragment of (comment||'').slice(2).trim().split(propertyDivider)) {
      const match=propertyStart.exec(fragment);
      if (!match) continue;
      const key=match[1].toLowerCase();
      const field=aliases[key]||key;
      properties.set(field,properties.has(field)?null:match[2].trim());
    }
    return properties;
  }

  function sourceChoices(candidate,text) {
    if (!text || (!canSelect(candidate.type) && !byteChoiceTypes.has(candidate.type))) return null;
    const {name,type}=candidate;
    const entries=splitTopLevel(text,';');
    const choices=new Map();
    for (const entry of entries) {
      const eq=findParameterDefault(entry);
      if (eq<1) return null;
      const raw=entry.slice(0,eq).trim(), label=entry.slice(eq+1).trim();
      const value=type==='String'
        ? normalizedDefault(name,type,raw.startsWith('"')?raw:'"'+raw+'"')
        : boolean(type)&&/^[01]$/.test(raw)?(raw==='1'?'true':'false'):normalizedDefault(name,type,raw);
      if (value===null || !label || choices.has(value)) return null;
      choices.set(value,label);
    }
    return choices.size>=2 && choices.has(candidate.default)
      ? Array.from(choices,([value,label])=>({value,label})) : null;
  }

  function sourceBounds(candidate,fields) {
    if (candidate.type==='String' || boolean(candidate.type)) return {};
    const bounds={};
    const actual=Number(candidate.default);
    for (const [field,side] of [['minimumValue',-1],['maximumValue',1]]) {
      const key=field.toLowerCase();
      if (!fields.has(key)) continue;
      const raw=fields.get(key);
      if (!raw) return {};
      let bound;
      try {
        bound=['float','double'].includes(candidate.type)?normalizeCppIntegerDefault(raw,candidate.name):
          normalizedDefault(candidate.name,candidate.type,raw);
      } catch (_) { return {}; }
      if (bound===null || !Number.isSafeInteger(Number(bound)) || side*(Number(bound)-actual)<0) return {};
      bounds[field]=bound;
    }
    return bounds;
  }

  function recommendedProperties(candidate) {
    const fields=sourceProperties(candidate.propertiesComment);
    const form=fields.get('species')?.toLowerCase();
    const flag=boolean(candidate.type);
    const choices=sourceChoices(candidate,fields.get('choices'));
    const selectable=canSelect(candidate.type);
    const options={species:flag?'checkbox':'input'};
    const radio=choices && choices.length<=10 && form!=='select' &&
      (!selectable || form==='radio' || byteChoiceTypes.has(candidate.type) ||
        (choices.length<=3 && candidate.used.some(u=>u.kind==='condition')));
    if (choices && !['input','checkbox'].includes(form) && (radio || selectable)) {
      options.species=radio?'radio':'select';
      options.choices=choices;
    } else if (flag && !fields.has('choices') && ['radio','select'].includes(form)) {
      options.species=form;
    }
    if (options.species==='input') Object.assign(options,sourceBounds(candidate,fields));
    const description=fields.get('description');
    if (description) options.description=description;
    const units=new Set(candidate.units);
    const declaredUnit=fields.get('unit');
    const canonicalUnit=unit=>unit.toLowerCase().replace(/[µμ]/g,'u').replace(/^мс$/u,'ms').replace(/^мкс$/u,'us');
    if (declaredUnit) units.add(canonicalUnit(declaredUnit));
    if (units.size===1 && (!fields.has('unit') || declaredUnit)) options.unit=declaredUnit||units.values().next().value;
    return options;
  }

  function suggestParameters(source,options) {
    source=String(source||'');
    return suggestParsedParameters(source,root.parseArduinoCode(source),options);
  }

  function suggestParsedParameters(source,parsed,{state,retained=new Set(),roleAnalysis=false,verifiedRoleReads}={}) {
    const directives=cppDirectives(source);
    const globals=globalSymbols(source,parsed,directives);
    const candidates=candidateDeclarations(source,parsed,state||parsed,globals,directives,roleAnalysis);
    if (!candidates.size) return [];
    if (root.ino2ubiConversionSafety?.professionalSource(source,parsed).length) return [];
    const macros=directives.filter(d=>d.kind==='define').map(d=>cppMacroDefinition(d.raw)).filter(Boolean);
    if (macros.some(m=>!groups(cppTokens(m.value)))) return [];
    const macroNames=new Set(macros.map(m=>m.name));
    if (stringTypeDeclaration.test(maskNonCode(parsed.global_declarations_raw)))
      for (const [name,candidate] of candidates) if (candidate.type==='String') candidates.delete(name);
    const entryPoints={};
    const functions=parseFunctions(source,entryPoints);
    const globalTokens=cppTokens(parsed.global_declarations_raw);
    const helpers=scalarHelpers(functions,globalTokens,roleAnalysis);
    if (parsed.global_includes.includes('#include <Arduino.h>') && !globalTokens.some(t=>t.text==='using')) {
      const globalNames=new Set(globalTokens.map(t=>t.text));
      for (const [name,params,result,unit] of [['millis',[],'unsigned long'],['micros',[],'unsigned long'],
        ['delay',['unsigned long'],'void','ms'],['delayMicroseconds',['unsigned int'],'void','us']]) {
        if (!helpers.has(name) && !macroNames.has(name) && !globalNames.has(name))
          helpers.set(name,{params,result,unit});
      }
    }
    const starts=[0];
    for (let at=source.indexOf('\n');at!==-1;at=source.indexOf('\n',at+1)) starts.push(at+1);
    function location(position) {
      let left=0, right=starts.length;
      while (left+1<right) {
        const mid=(left+right)>>1;
        if (starts[mid]<=position) left=mid;
        else right=mid;
      }
      return {line:left+1,column:position-starts[left]+1};
    }
    for (const token of globalTokens) {
      const candidate=candidates.get(token.text);
      if (!candidate) continue;
      if (token.pos===candidate.position) candidate.declared=true;
      else candidate.blocked=true;
    }
    for (const [name,candidate] of candidates)
      if (!candidate.declared || candidate.type.split(' ').some(t=>macroNames.has(t))) candidates.delete(name);
    if (!candidates.size) return [];
    for (const fn of [...Object.values(entryPoints),...Object.values(functions)]) {
      const formalPositions=new Set();
      let cursor=source.indexOf(fn.params,fn.paramsOpen+1);
      for (const [i,param] of splitFunctionParameters(fn.params).entries()) {
        const at=source.indexOf(param,cursor), eq=findParameterDefault(param);
        cursor=at+param.length;
        const formal=cppTokens(eq<0?param:param.slice(0,eq)).reverse()
          .find(t=>t.text===fn.parsed_params[i]?.name);
        if (formal) formalPositions.add(at+formal.pos);
      }
      for (const token of cppTokens(source.slice(fn.start,fn.bodyOpen))) {
        const candidate=candidates.get(token.text);
        if (candidate && (candidate.origin==='define' || !formalPositions.has(fn.start+token.pos))) candidate.blocked=true;
      }
      const section=entryPoints[fn.name]===fn?fn.name:'function';
      const body=source.slice(fn.bodyOpen+1,fn.end-1);
      let analyzed;
      try { analyzed=safeBodyUses(body,fn,globals,candidates,helpers,macroNames); }
      catch (_) {
        for (const t of cppTokens(body)) if (candidates.has(t.text)) candidates.get(t.text).blocked=true;
        continue;
      }
      const {tokens,locals,safe}=analyzed;
      for (const directive of analyzed.directives)
        for (const token of cppTokens(directive.raw))
          if (candidates.has(token.text)) candidates.get(token.text).blocked=true;
      for (let i=0;i<tokens.length;i++) {
        const {text:name,pos}=tokens[i], candidate=candidates.get(name);
        if (!candidate || candidate.blocked) continue;
        const access=cppNameAccess(tokens,i,locals.isValueName);
        const shadow=access==='plain' && locals.binding(name,pos);
        if (shadow || access==='member') {
          if (candidate.origin==='define') candidate.blocked=true;
          continue;
        }
        const use=safe.get(pos) || (roleAnalysis && candidate.origin!=='define' && verifiedRoleReads?.get(fn.bodyOpen+1+pos)===candidate.type && {kind:'argument'});
        if (!use || locals.inLambda(pos) || locals.isCapture(pos)) candidate.blocked=true;
        else {
          const {unit,...reading}=use;
          if (unit) candidate.units.add(unit);
          candidate.used.push({...location(fn.bodyOpen+1+pos),section,function:fn.name,...reading});
        }
      }
    }
    return [...candidates.values()].filter(c=>!c.blocked && (c.used.length || retained.has(c.name))).sort((a,b)=>a.position-b.position)
      .flatMap(c=>{
        const properties=recommendedProperties(c);
        if (!roleAnalysis && !retained.has(c.name) && c.origin==='variable' && !c.hint && !properties.choices && !c.units.size && !c.used.some(u=>
          u.comparison || u.factor || (boolean(c.type)&&u.kind==='condition'))) return [];
        const purpose=c.hint||(boolean(c.type)?'flag':c.used.some(u=>u.comparison)?'threshold':
          c.used.some(u=>u.factor)?'calibration':c.units.size?'timing':'setting');
        return [{name:c.name,type:c.type,sourceValue:c.sourceValue,default:c.default,origin:c.origin,
          scope:'instance',purpose,...properties,
          declaration:{...location(c.position),start:c.start,end:c.end},
          uses:c.used.sort((a,b)=>a.line-b.line||a.column-b.column)}];
      });
  }

  const editableFields=new Set(['name','type','default','species','scope','choices','description','unit',
    'minimumValue','maximumValue','folder','descriptionFormat','checkboxText','conditionType','condition',
    'isInsertWithoutBrackets']);
  const numericRanges={byte:[0,255],uint8_t:[0,255],int16_t:[-32768,32767],uint16_t:[0,65535],
    int:[-2147483648,2147483647],long:[-2147483648,2147483647],int32_t:[-2147483648,2147483647],
    'unsigned long':[0,4294967295],uint32_t:[0,4294967295],bool:[0,1],boolean:[0,1]};
  const rawFields={static:'static_declarations',extra:'extra_declarations'};
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const isFloat=type=>type==='float'||type==='double';

  function compatibleType(sourceType,type) {
    if (!parameterTypes.has(type)) return false;
    if (type===sourceType || (isFloat(sourceType) && isFloat(type))) return true;
    const domain=numericRanges[type];
    const target=sourceType==='int'?numericRanges.int16_t:
      isFloat(sourceType)?[-16777216,16777216]:numericRanges[sourceType];
    return Boolean(domain && target && domain[0]>=target[0] && domain[1]<=target[1]);
  }

  function approvalDefault(candidate,type,override) {
    const {name,type:sourceType}=candidate;
    const validate=root.ino2ubiProfessional.validateParameterDefault;
    const numeric=value=>boolean(sourceType)?Number(value==='true'):
      sourceType==='float'?Math.fround(Number(value)):Number(value);
    const original=numeric(candidate.default);
    const initial=sourceType===type || (isFloat(sourceType)&&isFloat(type))?candidate.default:
      boolean(type)?(original===1?'true':'false'):String(original);
    const checked=value=>{
      if (!['string','number','boolean'].includes(typeof value)) throw new Error('Недопустимое значение параметра '+name+'.');
      if (type==='String') {
        if (typeof value!=='string' || normalizedDefault(name,type,'"'+value+'"')!==value)
          throw new Error('Параметр '+name+': требуется простое строковое значение, сохраняемое FLProg без изменений.');
        return value;
      }
      const normalized=validate(name,{type,default:value});
      const number=Number(normalized);
      if ((type==='char' && (number<0 || number>127)) || (type==='int' && (number< -32768 || number>32767)) ||
          (isFloat(type) && (!Number.isFinite(Math.fround(number)) || number && !Math.fround(number))) ||
          (sourceType==='double' && isFloat(type) && !Object.is(number,Math.fround(number))))
        throw new Error('Параметр '+name+': значение не сохраняется в переносимом типе FLProg.');
      return normalized;
    };
    const originalTag=checked(initial);
    const expanded=boolean(type)?Number(originalTag==='true'):Number(originalTag);
    if (type!=='String' && !Object.is(sourceType==='float'?Math.fround(expanded):expanded,original))
      throw new Error('Параметр '+name+': исходное значение не представимо в типе '+type+'.');
    return override===undefined?originalTag:checked(override);
  }

  function rawCandidateDeclaration(parsed,candidate) {
    for (const {kind,index,position} of parsed.declaration_order) {
      const field=rawFields[kind];
      if (!field || position!==candidate.declaration.start) continue;
      const tokens=cppTokens(parsed[field][index]).map(t=>t.text);
      const separator=tokens.findIndex(token=>token==='='||token==='{');
      if (separator<1 || tokens[separator-1]!==candidate.name || tokens.at(-1)!==';') continue;
      const braced=tokens[separator]==='{';
      if (braced && tokens.at(-2)!=='}') continue;
      if (same(tokens.slice(separator+1,braced?-2:-1),cppTokens(candidate.sourceValue).map(t=>t.text)))
        return {field,index};
    }
    throw new Error('Параметр '+candidate.name+': объявление нельзя безопасно удалить отдельно.');
  }

  function checkApprovalDependencies(parsed,state,candidates,buildOptions) {
    const helpers=new Map();
    for (const fn of Object.values(parsed.functions)) {
      if (!helpers.has(fn.name)) helpers.set(fn.name,[]);
      helpers.get(fn.name).push(fn.body,fn.params);
    }
    const names=new Set(candidates.keys());
    const referenced=(text,found)=>{
      for (const {text:token} of cppTokens(String(text??''))) if (names.has(token)) found.add(token);
    };
    const extraCode=[buildOptions.additionalHeader,...(buildOptions.codeParts||[]).map(part=>part?.source),
      ...Object.values(buildOptions.commonCode||{}).filter(text=>typeof text==='string')];
    const external=new Set();
    for (const text of extraCode) referenced(text,external);
    if (external.size) throw new Error('Параметры используются в дополнительных фрагментах: '+[...external].join(', ')+'.');
    const globalValues=Object.values(state.variables||{}).filter(v=>v.role==='variable').map(v=>v.default);
    const macros=(state.defines||[]).filter(d=>d.role==='global' && !names.has(d.name)).map(d=>d.value);
    const dependencies=new Set();
    for (const text of [...globalValues,...macros]) referenced(text,dependencies);
    const examined=new Set();
    const queue=[parsed.global_declarations_raw,...globalValues,...macros,...extraCode];
    for (let i=0;i<queue.length;i++) {
      for (const {text:token} of cppTokens(String(queue[i]??''))) {
        if (examined.has(token) || !helpers.has(token)) continue;
        examined.add(token);
        queue.push(...helpers.get(token));
      }
    }
    for (const [name,candidate] of candidates)
      if (candidate.uses.some(use=>use.section==='function' && examined.has(use.function))) dependencies.add(name);
    if (dependencies.size) throw new Error('Параметры влияют на глобальные объявления или вызовы вне проверенных секций: '+
      [...dependencies].join(', ')+'.');
  }

  function parameterCandidateDefaults(candidate) {
    const defaults={};
    for (const type of parameterTypes) if (compatibleType(candidate.type,type)) {
      try { defaults[type]=approvalDefault(candidate,type); }
      catch (_) { /* The original value cannot be represented in this type. */ }
    }
    return defaults;
  }

  function parameterEntries(state) {
    return [...Object.entries(state.variables),...state.defines.map(def=>[def.name,def])];
  }

  function usedParameterNames(entries) {
    return new Set(entries.filter(([,info])=>['input','output','parameter'].includes(info.role))
      .map(([name,info])=>info.alias||name));
  }

  function checkedParameterName(key,name,usedNames) {
    if (typeof name!=='string' || !name.trim() || usedNames.has(name.trim()))
      throw new Error('Параметр '+key+': пустое или занятое имя «'+name+'».');
    return name.trim();
  }

  function checkEditableProperties(key,changes) {
    if (!changes || typeof changes!=='object' || Array.isArray(changes) ||
        Object.keys(changes).some(field=>!editableFields.has(field)))
      throw new Error('Параметр '+key+': неподдерживаемые свойства параметра.');
  }

  function validateParameterDraft(source,state,buildOptions,validateDraft) {
    if (validateDraft) {
      validateDraft(state);
      return state;
    }
    const {xml}=root.ino2ubiProfessional.build({...buildOptions,blocks:undefined,
      template:buildOptions.template||root.ino2ubiProfessionalTemplate,source,state,
      allowMultipleInstances:buildOptions.allowMultipleInstances??true,
      setupCode:root.extractFunctionBody(source,'setup'),loopCode:root.extractFunctionBody(source,'loop')});
    if (new root.DOMParser().parseFromString(xml,'application/xml').querySelector('parsererror'))
      throw new Error('Свойства подтверждённых параметров образуют недопустимый XML.');
    return state;
  }

  // Parameters declared with an explicit role already have a type chosen in the project.
  function updateDeclaredParameter(source,{key,define,changes},{state,buildOptions={},validateDraft}) {
    const index=define?state.defines.findIndex(def=>def.name===key):-1;
    const existing=define?state.defines[index]:state.variables[key];
    checkEditableProperties(key,changes);
    const {name, type, default:value, ...properties}=changes;
    if (existing?.role!=='parameter' || existing.candidateSourceType || type!==(existing.type || 'String'))
      throw new Error('Параметр '+key+': роль или тип изменились. Откройте свойства заново.');
    const usedNames=usedParameterNames(parameterEntries(state).filter(([,info])=>info!==existing));
    const alias=checkedParameterName(key,name,usedNames);
    const info={...existing,...properties,alias,type,default:value};
    const draft={...state};
    if (define) {
      draft.defines=[...state.defines];
      draft.defines[index]={...info,value};
    } else draft.variables={...state.variables,[key]:info};
    return validateParameterDraft(source,draft,buildOptions,validateDraft);
  }

  function applyParameterCandidates(source,confirmations,{state,buildOptions={},validateDraft}={}) {
    const draft=approvedParameterDraft(source,confirmations,state,buildOptions);
    return validateParameterDraft(source,draft,buildOptions,validateDraft);
  }

  function approvedParameterDraft(source,confirmations,state,buildOptions,analysis) {
    if (!Array.isArray(confirmations) || !confirmations.length)
      throw new Error('Нужен непустой список явно подтверждённых кандидатов.');
    source=String(source||'');
    const parsed=analysis?.parsed ?? root.parseArduinoCode(source);
    const current=state||parsed;
    if (!['setup','loop'].every(name=>parsed.entry_points.includes(name)))
      throw new Error('Для преобразования параметров нужны функции Arduino setup() и loop().');
    const expectedRaw={static_declarations:[...parsed.static_declarations],extra_declarations:[...parsed.extra_declarations]};
    for (const info of Object.values(current.variables||{})) {
      const raw=info.candidateRawDeclaration;
      if (info.role==='parameter' && raw && Object.hasOwn(expectedRaw,raw.field) && Number.isInteger(raw.index))
        expectedRaw[raw.field][raw.index]='';
    }
    if (['global_declarations_raw','global_includes','declaration_order','functions','entry_points'].some(key=>
        !same(parsed[key],current[key])) || Object.keys(expectedRaw).some(key=>!same(expectedRaw[key],current[key])))
      throw new Error('Структура проекта устарела. Повторите разбор скетча перед применением параметров.');
    for (const [name,original] of Object.entries(parsed.variables)) {
      const info=current.variables?.[name];
      if ((info?.candidateSourceType||info?.type)!==original.type)
        throw new Error('Тип '+name+' в настройках проекта отличается от исходного C++.');
    }
    const retained=new Set(parameterEntries(current).filter(([,info])=>info.role==='parameter' && info.candidateSourceType)
      .map(([name])=>name));
    const available=analysis?.proposals ?? new Map(suggestParsedParameters(source,parsed,{retained}).map(candidate=>[candidate.name,candidate]));
    const selected=new Map();
    for (const request of confirmations) {
      const {candidate,changes={},update=false}=request||{};
      const fresh=available.get(candidate?.name);
      if (!fresh || !same(fresh,candidate)) throw new Error('Кандидат '+(candidate?.name||'без имени')+' устарел или небезопасен.');
      const existing=fresh.origin==='define'?current.defines.find(def=>def.name===fresh.name):current.variables?.[fresh.name];
      if (selected.has(fresh.name)) throw new Error('Кандидат '+fresh.name+' подтверждён повторно.');
      if (update ? existing?.role!=='parameter' || existing.candidateSourceType!==fresh.type :
          existing && existing.role!==(fresh.origin==='define'?'global':'variable'))
        throw new Error('Роль '+fresh.name+' уже назначена в проекте.');
      checkEditableProperties(fresh.name,changes);
      selected.set(fresh.name,{candidate:fresh,changes,previous:update?existing:null});
    }
    const reviewed=new Map([...selected].map(([key,{candidate}])=>[key,candidate]));
    const existingParameters=parameterEntries(current);
    for (const [key,info] of existingParameters) if (info.role==='parameter' && info.candidateSourceType) {
      const verified=available.get(key);
      if (!verified || verified.type!==info.candidateSourceType)
        throw new Error('Ранее подтверждённый параметр '+key+' больше не соответствует исходнику.');
      reviewed.set(key,verified);
    }
    checkApprovalDependencies(parsed,current,reviewed,buildOptions);
    const draft={...current,...expectedRaw,variables:{...current.variables},defines:[...current.defines]};
    const usedNames=usedParameterNames(existingParameters.filter(([key,info])=>selected.get(key)?.previous!==info));
    for (const [key,{candidate,changes,previous}] of selected) {
      const {name=previous?.alias??key,type=previous?.type??candidate.type,scope=previous?.scope??candidate.scope,
        default:value=type===previous?.type?previous.default:undefined,...properties}=changes;
      const alias=checkedParameterName(key,name,usedNames);
      usedNames.add(alias);
      if (!compatibleType(candidate.type,type))
        throw new Error('Параметр '+key+': тип '+type+' несовместим с исходным '+candidate.type+'.');
      if (properties.isInsertWithoutBrackets)
        throw new Error('Параметр '+key+': подстановка произвольного C++ вместо строкового значения небезопасна.');
      if (['description','unit'].some(field=>properties[field]!=null && typeof properties[field]!=='string'))
        throw new Error('Параметр '+key+': описание и единица измерения должны быть строками.');
      const species=properties.species ?? (type===previous?.type?previous.species:
        type===candidate.type?candidate.species:boolean(type)?'checkbox':'input');
      const suggested={description:candidate.description,unit:candidate.unit};
      if (type===candidate.type && species===candidate.species)
        for (const field of ['choices','minimumValue','maximumValue']) suggested[field]=candidate[field];
      const oldProperties={...previous};
      if (type!==previous?.type || species!==previous?.species)
        for (const field of ['choices','minimumValue','maximumValue','checkboxText']) delete oldProperties[field];
      const info={...suggested,...oldProperties,...properties,role:'parameter',alias,type,scope,species,
        default:approvalDefault(candidate,type,value),candidateSourceType:candidate.type};
      if (Array.isArray(info.choices)) info.choices=Array.from(info.choices,choice=>
        choice?.value==null?choice:{...choice,value:approvalDefault(candidate,type,choice.value)});
      if (!isFloat(type) && type!=='String' && !boolean(type))
        for (const field of ['minimumValue','maximumValue']) if (info[field]!=null)
          info[field]=approvalDefault(candidate,type,info[field]);
      if (Array.isArray(info.folder)) info.folder=Array.from(info.folder);
      if (candidate.origin==='define') {
        const original=parsed.defines.find(def=>def.name===key);
        const index=draft.defines.findIndex(def=>def.name===key);
        if (index<0 || (!previous && !same(draft.defines[index].value,original.value)) || draft.defines[index].raw!==original.raw)
          throw new Error('Макрос '+key+' изменён в настройках проекта.');
        draft.defines[index]={...draft.defines[index],...info,value:info.default};
      } else {
        const original=parsed.variables[key], active=draft.variables[key];
        if (!previous && (original ? !active || ['default','qualifiers'].some(field=>!same(active[field],original[field])) : active))
          throw new Error('Объявление '+key+' изменено в настройках проекта.');
        if (!original) {
          const raw=rawCandidateDeclaration(parsed,candidate);
          draft[raw.field][raw.index]='';
          info.candidateRawDeclaration=raw;
        }
        draft.variables[key]={...info,position:candidate.declaration.start};
      }
    }
    return draft;
  }

  function restoreConfirmedParameters(source,draft,previous) {
    const confirmed=[
      ...Object.entries(previous.variables).map(([name,info])=>({name,info,define:false})),
      ...previous.defines.map(info=>({name:info.name,info,define:true}))
    ].filter(({info})=>info.role==='parameter' && info.candidateSourceType);
    const issues=[];
    if (!confirmed.length) return {draft,issues};
    const retained=new Set(confirmed.map(({name})=>name));
    const parsed=root.parseArduinoCode(source);
    const proposals=new Map(suggestParsedParameters(source,parsed,{retained}).map(candidate=>[candidate.name,candidate]));
    let globals;
    const requests=confirmed.flatMap(({name,info,define})=>{
      function skip(reason) {
        issues.push({name,info,reason});
        return [];
      }
      const candidate=proposals.get(name);
      if (candidate && (candidate.origin==='define')!==define)
        return skip('изменился вид исходного объявления');
      if (!candidate) {
        globals ??= globalSymbols(source,draft,cppDirectives(source));
        const declaration=define?draft.defines.find(item=>item.name===name):globals.get(name);
        const type=define?literalType(declaration?.value || ''):declaration?.type;
        if (type && type!==info.candidateSourceType)
          return skip(`тип исходного объявления изменился с ${info.candidateSourceType} на ${type}`);
        if (!declaration && (define || !globals.has(name)) &&
            !cppTokens(draft.global_declarations_raw).some(token=>token.text===name))
          return skip('исходное объявление удалено или переименовано');
        return skip('новое объявление или его использование не проходит проверку безопасной подстановки');
      }
      if (candidate.type!==info.candidateSourceType)
        return skip(`тип исходного объявления изменился с ${info.candidateSourceType} на ${candidate.type}`);
      const changes=Object.fromEntries(Object.entries(info).filter(([field])=>editableFields.has(field) && field!=='name'));
      changes.name=info.alias ?? name;
      if (define) changes.default=info.value;
      return [{candidate,changes}];
    });
    return {draft:requests.length?approvedParameterDraft(source,requests,draft,{},{parsed,proposals}):draft,issues};
  }

  // Same substitution proof as candidate review, independent of naming hints or current role.
  root.ino2ubiProfessional.normalizeRoleDefault=normalizedDefault;
  root.ino2ubiProfessional.analyzeParameterSubstitution=(source,parsed,verifiedRoleReads)=>
    suggestParsedParameters(source,parsed,{roleAnalysis:true,verifiedRoleReads,retained:new Set([...Object.keys(parsed.variables),...parsed.defines.filter(d=>d.role==='parameter').map(d=>d.name)])});
  root.ino2ubiProfessional.suggestParameters=suggestParameters;
  root.ino2ubiProfessional.applyParameterCandidates=applyParameterCandidates;
  root.ino2ubiProfessional.parameterCandidateDefaults=parameterCandidateDefaults;
  root.ino2ubiProfessional.updateDeclaredParameter=updateDeclaredParameter;
  root.ino2ubiProfessional.restoreConfirmedParameters=restoreConfirmedParameters;
})(window);
