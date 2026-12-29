/**
 * Парсер Arduino скетчей (.ino) — извлечение переменных, функций, директив (порт с Python)
 */
const PRIMITIVE_TYPES_LIST = [...PRIMITIVE_TYPES].sort((a, b) => b.length - a.length);
const PRIMITIVE_TYPE_REGEX = new RegExp(
  '^(' + PRIMITIVE_TYPES_LIST.map(t => t.replace(/\s+/g, '\\s+')).join('|') + ')\\b\\s+([\\s\\S]+)$'
);

// Match C++11 raw openers at token boundaries, then find their exact closing delimiter.
function cppRawLiteralAt(source, pos) {
  const opener = /(?:u8|[uUL])?R"((?:(?![$@\x60()\\])[!-~]){0,16})\(/y;
  opener.lastIndex = pos;
  const head = opener.exec(source);
  if (!head) return null;
  const close = ')' + head[1] + '"';
  const stop = source.indexOf(close, opener.lastIndex);
  return {end:stop < 0 ? source.length : stop + close.length, close, closed:stop >= 0};
}

function* cppLexemes(source) {
  const pattern = /\/\/(?:\\\r?\n|[^\r\n])*|\/\*|(?:u8|[uUL])?"(?:\\(?:\r?\n|[^\r\n])|[^"\\\r\n])*"|(?:u8|[uUL])?'(?:\\(?:\r?\n|[^\r\n])|[^'\\\r\n])*'|[A-Za-z_]\w*|\d[\w.']*|::|->|\|\||&&|\+\+|--|[^\s]/g;
  let match;
  while ((match = pattern.exec(source))) {
    const [token] = match, pos = match.index;
    let kind;
    if (token === '/*') {
      const stop = source.indexOf('*/', pattern.lastIndex);
      pattern.lastIndex = stop < 0 ? source.length : stop + 2;
      kind = 'block';
    } else if (token.startsWith('//')) kind = 'line';
    else if (/^(?:u8|[uUL])?R$/.test(token)) {
      const raw = cppRawLiteralAt(source, pos);
      if (raw) { pattern.lastIndex = raw.end; kind = 'raw'; }
    } else if (/^(?:u8|[uUL])?["']/.test(token)) kind = 'literal';
    yield {text:source.slice(pos, pattern.lastIndex), pos, kind};
  }
}

function maskCppLexemes(source, hide) {
  let result = '', cursor = 0;
  for (const token of cppLexemes(source)) {
    if (!hide(token)) continue;
    result += source.slice(cursor, token.pos) + token.text.replace(/[^\r\n]/g, ' ');
    cursor = token.pos + token.text.length;
  }
  return result + source.slice(cursor);
}

function maskComments(text, onLineComment) {
  return maskCppLexemes(text, ({kind,pos})=>{
    if (kind === 'line') onLineComment?.(pos);
    return kind === 'line' || kind === 'block';
  });
}

function maskNonCode(text) {
  return maskCppLexemes(text, token=>Boolean(token.kind));
}

function maskCppRawLiterals(text) {
  return maskCppLexemes(text, token=>token.kind === 'raw');
}

function cppTokens(source) {
  return Array.from(cppLexemes(source))
    .filter(({kind})=>kind !== 'line' && kind !== 'block')
    .map(({text,pos})=>({text,pos}));
}

function cppIncludeHeaders(source) {
  return cppDirectives(source).filter(d=>d.kind === 'include')
    .map(d=>/^#[ \t]*include[ \t]*[<"]([^>"]+)[>"]/.exec(d.raw)?.[1]).filter(Boolean);
}

function cppDirectives(source) {
  const uncommented=maskComments(source), structural=maskNonCode(uncommented);
  let cursor=0, depth=0;
  return Array.from(structural.matchAll(/^[ \t]*#(?:[^\r\n]*\\\r?\n)*[^\r\n]*/gm),m=>{
    for (;cursor<m.index;cursor++) {
      if (structural[cursor]==='{') depth++;
      else if (structural[cursor]==='}') depth=Math.max(0,depth-1);
    }
    const position=m.index, end=position+m[0].length;
    cursor=end;
    return {kind:/^\s*#[ \t]*(\w+)/.exec(m[0])?.[1]||'',position,end,depth,
      raw:uncommented.slice(position,end).trim(), source:source.slice(position,end), multiline:/\r?\n/.test(m[0])};
  });
}

function cppMacroDefinition(line) {
  const source=line.trim();
  const head=/^#[ \t]*define[ \t]+([A-Za-z_]\w*)/.exec(source);
  if (!head) return null;
  const tail=source.slice(head[0].length);
  const match=/^(?:\(([^()\r\n]*)\))([\s\S]*)$/.exec(tail);
  if (!match) return tail.startsWith('(')?null:{name:head[1],parameters:null,value:tail.trim()};
  const [,formals,value]=match;
  const args=formals.trim()?formals.split(',').map(s=>s.trim()):[];
  const parameters=new Set(args);
  if (parameters.size!==args.length ||
      args.some((arg,i)=>!/^[A-Za-z_]\w*$/.test(arg) && !(arg==='...' && i===args.length-1))) return null;
  if (parameters.has('...')) parameters.add('__VA_ARGS__');
  return {name:head[1],parameters,value:value.trim()};
}

function cppMacroReference(macro,tokens,index,directiveKind) {
  if (!macro.parameters || tokens[index+1]?.text==='(') return true;
  if (/^(?:ifdef|ifndef|elifdef|elifndef|undef)$/.test(directiveKind)) return true;
  return tokens[index-1]?.text==='defined' ||
    (tokens[index-1]?.text==='(' && tokens[index-2]?.text==='defined');
}

function maskCppDirectives(text,directives) {
  let cursor=0, result='';
  for (const directive of directives) {
    result+=text.slice(cursor,directive.position)+text.slice(directive.position,directive.end).replace(/[^\r\n]/g,' ');
    cursor=directive.end;
  }
  return result+text.slice(cursor);
}

function cppNameAccess(tokens, index, isValueName, allowQualifier=false) {
  const prior=tokens[index-1]?.text || '';
  if (prior==='goto' || (tokens[index+1]?.text===':' && ['','{','}',';'].includes(prior))) return 'member';
  if (!allowQualifier && tokens[index+1]?.text === '::') return 'member';
  let before=index-1;
  if (['template','~'].includes(tokens[before]?.text)) before--;
  const op=tokens[before]?.text;
  if (op==='.' || op==='->') return 'member';
  if (op!=='::') return 'plain';
  // A leading :: after an operator or an expression keyword bypasses local lookup.
  const left=tokens[before-1]?.text || '';
  if (left==='>' || left===')') {
    const open=left==='>'?'<':'(';
    let depth=1;
    for (let i=before-2;i>=0;i--) {
      const t=tokens[i].text;
      if ([';','{','}'].includes(t)) break;
      if (t===left) depth++;
      if (t===open && --depth===0) {
        const prior=tokens[i-1];
        const name=prior?.text || '';
        const qualifier=left==='>' ? /^[A-Za-z_]\w*$/.test(name) && !isValueName?.(name,prior.pos) : name==='decltype';
        return qualifier?'member':'global';
      }
    }
    return 'global';
  }
  return /^[A-Za-z_]\w*$/.test(left) &&
    !/^(?:return|co_return|throw|case|new|delete|sizeof|alignof|decltype|noexcept|const|volatile|and|or|not|xor|bitand|bitor|compl|and_eq|or_eq|xor_eq|not_eq)$/.test(left)
    ? 'member' : 'global';
}

// Recognize bindings in statement bodies without resolving C++ types or overloads.
// Offsets refer to the original text and are shared by tag and parameter rewriting.
function cppLocalBindings(source, watched=new Set(), formalNames=new Set(), region='body', isGlobalValue=()=>false, knownTypes=new Set()) {
  source=String(source || '');
  const noComments=maskComments(source);
  const branchEnds=[], activeBranches=[];
  const directives=noComments.includes('#')
    ? maskNonCode(noComments).matchAll(/^[ \t]*#(?:[^\r\n]*\\\r?\n)*[^\r\n]*/gm) : [];
  let clean='', afterDirective=0;
  for (const match of directives) {
    clean+=noComments.slice(afterDirective,match.index)+match[0].replace(/[^\r\n]/g,' ');
    afterDirective=match.index+match[0].length;
    const directive=/^\s*#[ \t]*(if|ifdef|ifndef|elif|else|endif)\b/.exec(match[0])?.[1];
    if (!directive) continue;
    if (directive==='elif' || directive==='else' || directive==='endif') {
      const start=activeBranches.pop();
      if (start!==undefined) branchEnds.push({start,end:match.index});
    }
    if (directive!=='endif') activeBranches.push(match.index);
  }
  clean+=noComments.slice(afterDirective);
  const tokens=cppTokens(clean), size=tokens.length;
  const text=i=>tokens[i]?.text || '';
  const pos=i=>tokens[i]?.pos ?? source.length;
  const id=i=>/^[A-Za-z_]\w*$/.test(text(i));
  const pairs=new Map(), stack=[];
  const closing=new Map([['(',')'],['[',']'],['{','}']]);
  for (let i=0;i<size;i++) {
    const t=text(i);
    if (closing.has(t)) stack.push(i);
    else if (t===closing.get(text(stack[stack.length-1]))) pairs.set(stack.pop(),i);
  }
  const bindings=new Map(), lambdas=[], captures=new Set(), uncertainDeclarators=[], topLevelStatements=[], labels=[];
  const qualifiers=new Set(['const','volatile','static','constexpr','constinit','register','thread_local','mutable']);
  const primitive=new Set(['auto','bool','boolean','byte','char','wchar_t','char16_t','char32_t','short','int','long',
    'signed','unsigned','float','double','void','size_t','String',...PRIMITIVE_TYPES_LIST]);
  const keywords=new Set(['return','co_return','throw','delete','new','goto','continue','break','case','default',
    'static_assert','else','do','try','catch','sizeof','alignof','decltype','noexcept','this','true','false']);
  const control=new Set(['for','if','while','switch','catch']);
  function ambiguous(i, shape) {
    const line=source.slice(0,pos(i)).split('\n').length;
    const error=new Error('Code Professional: строка фрагмента '+line+', «'+text(i)+'»: неоднозначная область имени ('+shape+').');
    error.cppScopeOffset=pos(i);
    throw error;
  }
  function rejectWatched(start,end,shape) {
    for (let i=start;i<end;i++)
      if (watched.has(text(i)) && cppNameAccess(tokens,i)==='plain') ambiguous(i,shape);
  }
  function bind(i, start, end, rename=true, scalar) {
    const name=text(i);
    if (knownTypes.has(name)) ambiguous(i,'локальное имя скрывает пользовательский тип');
    for (const branch of branchEnds) {
      if (branch.start<pos(i) && pos(i)<branch.end && branch.end<pos(end) &&
          tokens.slice(start,end).some((t,j)=>t.pos>=branch.end && t.text===name && cppNameAccess(tokens,start+j)==='plain'))
        ambiguous(i,'объявление в ветке препроцессора');
    }
    if (!bindings.has(name)) bindings.set(name,[]);
    bindings.get(name).push({at:pos(i),start:pos(start),end:pos(end),rename,scalar});
  }
  function angleEnd(open,end) {
    let depth=0;
    for (let i=open;i<end;i++) {
      if (pairs.has(i)) { i=pairs.get(i); continue; }
      if (text(i)==='<') depth++;
      else if (text(i)==='>' && --depth===0) return i;
      else if ([';','?'].includes(text(i))) break;
    }
    return -1;
  }
  function segments(start,end,separators,firstOnly=false) {
    const result=[];
    let first=start, ternary=0;
    for (let i=start;i<end;i++) {
      if (pairs.has(i)) { i=pairs.get(i); continue; }
      if (text(i)==='<' && id(i-1)) {
        const close=angleEnd(i,end);
        if (close>=0 && ['(','{','::'].includes(text(close+1))) { i=close; continue; }
      }
      if (text(i)==='?') ternary++;
      if (text(i)===':' && ternary) { ternary--; continue; }
      if (separators.includes(text(i))) {
        result.push({first,end:i,separator:text(i)});
        if (firstOnly) return result;
        first=i+1;
      }
    }
    result.push({first,end});
    return result;
  }
  function declaration(start,end,scopeEnd,options={}) {
    let i=start;
    while (text(i)==='[' && text(i+1)==='[' && pairs.has(i)) i=pairs.get(i)+1;
    while (qualifiers.has(text(i))) i++;
    if (['struct','class','union','enum','using','typedef','extern'].includes(text(i))) {
      rejectWatched(i+1,end,text(i));
      return;
    }
    const deduced=text(i)==='decltype' && text(i+1)==='(' && pairs.has(i+1);
    const typeStart=i;
    let typeEnd=i+(text(i)==='::'?1:0)+1;
    while (text(typeEnd)==='::' && id(typeEnd+1)) typeEnd+=2;
    const typeName=tokens.slice(i+(text(i)==='::'?1:0),typeEnd).map(t=>t.text).join('');
    const isolatedType=knownTypes.has(typeName);
    const known=isolatedType || deduced || primitive.has(text(i)) || /^(?:u?int(?:8|16|32|64)_t|ptrdiff_t)$/.test(text(i));
    let ambiguousTemplate=false;
    if (known) {
      i=deduced?pairs.get(i+1)+1:isolatedType?typeEnd:i+1;
      while (qualifiers.has(text(i)) || /^(?:signed|unsigned|char|short|int|long|double)$/.test(text(i))) i++;
    } else {
      if (keywords.has(text(i))) return;
      if (text(i)==='::') i++;
      if (!id(i)) return;
      do {
        i++;
        if (text(i)==='<') {
          const close=angleEnd(i,end);
          if (close<0) return;
          if (i===start+1 && (watched.has(text(start)) || bindings.has(text(start)) || formalNames.has(text(start))))
            return;
          if (!tokens.slice(i+1,close).some(t=>primitive.has(t.text))) ambiguousTemplate=true;
          i=close+1;
        }
        if (text(i)!=='::' || !id(i+1)) break;
        i++;
      } while (i<end);
      while (qualifiers.has(text(i))) i++;
      if (['*','&','&&'].includes(text(i)) && !options.argument) {
        // An unknown type followed by a pointer/reference declarator can look
        // like an expression. Check the whole declarator before reporting it.
        let name=i;
        const limit=segments(i,end,[','],true)[0].end;
        while (['*','&','&&'].includes(text(name)) || qualifiers.has(text(name))) name++;
        let tail=name+1;
        while (tail<limit) {
          if (text(tail)==='[' && pairs.has(tail)) tail=pairs.get(tail)+1;
          else if (text(tail)==='__attribute__' && text(tail+1)==='(' && pairs.has(tail+1)) tail=pairs.get(tail+1)+1;
          else break;
        }
        // A control condition itself requires a brace-or-equals initializer
        // for a declaration. An init-statement before the semicolon does not.
        const initializer=(text(tail)==='=' && text(tail+1)!=='=') ||
          ((text(tail)==='{' || (!options.condition && text(tail)==='(')) && pairs.get(tail)===limit-1);
        const declarator=initializer || (!options.condition && tail===limit);
        const global=text(start)==='::' && start+2===i;
        if (name<limit && watched.has(text(name)) && declarator)
          uncertainDeclarators.push({name, operand:global?start+1:start===i-1?start:null, global});
        return;
      }
    }
    while (text(i)==='[' && text(i+1)==='[' && pairs.has(i)) i=pairs.get(i)+1;
    const names=['&','&&'].includes(text(i))?i+1:i;
    if (known && text(names)==='[' && pairs.has(names)) {
      const close=pairs.get(names);
      for (const part of segments(names+1,close,[',']))
        if (id(part.first) && part.end===part.first+1)
          bind(part.first,options.visible ?? close+1,scopeEnd);
        else rejectWatched(part.first,part.end,'структурированное объявление');
      return;
    }
    for (const part of segments(i,end,[','])) {
      let name=part.first;
      while (['*','&','&&'].includes(text(name)) || qualifiers.has(text(name))) name++;
      while (text(name)==='[' && text(name+1)==='[' && pairs.has(name)) name=pairs.get(name)+1;
      if (!id(name) || name>=part.end) {
        if (known && text(name)==='(') rejectWatched(name,part.end,'сложный декларатор');
        return;
      }
      const next=text(name+1);
      if (name+1!==part.end && !['=','[','{','('].includes(next)) return;
      if (ambiguousTemplate && (name+1===part.end || next==='(') && !options.argument) {
        if (watched.has(text(name))) ambiguous(name,'шаблонный тип или выражение');
        continue;
      }
      if (next==='(') {
        const first=text(name+2), after=text(name+3);
        const unknown=id(name+2) && !watched.has(first) && !bindings.has(first) && !formalNames.has(first)
          && !keywords.has(first);
        const possiblyType=unknown && ([')','(','::','*','&','&&'].includes(after) || id(name+3));
        if (pairs.get(name+1)===name+2 || primitive.has(first) || possiblyType) {
          if (watched.has(text(name))) ambiguous(name,'объявление функции или объекта');
          continue;
        }
      }
      const scalar=known && !isolatedType && !deduced && name===part.first && next!=='[' ? {
        type:tokens.slice(typeStart,i).map(t=>t.text).filter(t=>!qualifiers.has(t)).join(' '),
        volatile:tokens.slice(start,i).some(t=>t.text==='volatile'),
        editableInitializer:!tokens.slice(start,i).some(t=>['const','static','constexpr','constinit','thread_local'].includes(t.text))
      } : undefined;
      bind(name,options.visible ?? name,scopeEnd,options.rename!==false,scalar);
    }
  }
  function expressions(start,end) {
    for (let i=start;i<end;i++) {
      if (text(i)!=='[' || !pairs.has(i) || id(i-1) && !keywords.has(text(i-1))) continue;
      const captureEnd=pairs.get(i);
      let head=captureEnd+1;
      if (text(head)==='<') {
        const close=angleEnd(head,end);
        if (close<0) continue;
        rejectWatched(head+1,close,'шаблонный параметр лямбды');
        head=close+1;
      }
      let argsEnd=head;
      const hasArgs=text(head)==='(' && pairs.has(head);
      if (hasArgs) argsEnd=pairs.get(head);
      let body=hasArgs?argsEnd+1:head;
      while (['mutable','constexpr','consteval','noexcept','static'].includes(text(body))) {
        if (text(body++)==='noexcept' && pairs.has(body) && text(body)==='(') body=pairs.get(body)+1;
      }
      if (text(body)==='->') {
        body++;
        while (body<end && !['{',';',')',']','='].includes(text(body))) body++;
      }
      if (text(body)!=='{' || !pairs.has(body)) continue;
      const finish=pairs.get(body);
      lambdas.push({start:pos(captureEnd),end:pos(finish)});
      for (const capture of segments(i+1,captureEnd,[','])) {
        const name=text(capture.first)==='&'?capture.first+1:capture.first;
        if (id(name) && ['=','{','('].includes(text(name+1)))
          bind(name,body+1,finish);
        else if (id(name) && text(name)!=='this') captures.add(pos(name));
        else if (!id(name) && capture.end-capture.first>1)
          rejectWatched(capture.first,capture.end,'захват лямбды');
        expressions(name+1,capture.end);
      }
      if (hasArgs)
        for (const arg of segments(head+1,argsEnd,[',']))
          declaration(arg.first,arg.end,finish,{argument:true,rename:false});
      statements(body+1,finish);
      i=finish;
    }
  }
  function statement(start,end,scopeEnd,details) {
    const t=text(start);
    if (t==='{' && pairs.has(start)) {
      const close=pairs.get(start);
      statements(start+1,close);
      return close+1;
    }
    let open=start+1;
    if (t==='if' && text(open)==='constexpr') open++;
    if (control.has(t) && text(open)==='(' && pairs.has(open)) {
      const close=pairs.get(open);
      let next=statement(close+1,end);
      const hasElse=t==='if' && text(next)==='else';
      if (details && t==='if') details.hasElse=hasElse;
      if (hasElse) next=statement(next+1,end);
      const header=segments(open+1,close,t==='for'?[';',':']:[';']);
      for (const part of header) {
        if (part===header[0] || t==='if' || t==='switch' || (t==='for' && part.separator===':'))
          declaration(part.first,part.end,next,{visible:part.separator===':'?close+1:undefined,
            argument:t==='catch'||part.separator===':',
            condition:['if','while','switch'].includes(t) && part.separator!==';'});
        expressions(part.first,part.end);
      }
      return next;
    }
    if (t==='do') {
      const bodyEnd=statement(start+1,end);
      if (text(bodyEnd)==='while' && pairs.has(bodyEnd+1)) {
        const close=pairs.get(bodyEnd+1);
        expressions(bodyEnd+2,close);
        return close+1+(text(close+1)===';'?1:0);
      }
      return bodyEnd;
    }
    if (t==='try' && text(start+1)==='{') return statement(start+1,end);
    if (t==='case') {
      const label=segments(start+1,end,[':', ';'],true)[0];
      if (label.separator===':') return label.end+1;
    }
    if (id(start) && text(start+1)===':') {
      labels.push({name:text(start),pos:pos(start)});
      return start+2;
    }
    let stop=start;
    while (stop<end && text(stop)!==';') {
      if (pairs.has(stop)) stop=pairs.get(stop);
      stop++;
    }
    const next=Math.min(stop+1,end);
    declaration(start,stop,scopeEnd ?? next);
    expressions(start,stop);
    return next;
  }
  function statements(start,end,topLevel=false) {
    for (let i=start;i<end;) {
      const details=topLevel?{}:undefined;
      const next=statement(i,end,end,details);
      if (topLevel) topLevelStatements.push({start:pos(i),end:pos(next-1)+text(next-1).length,...details});
      i=next;
    }
  }
  if (region==='body') {
    statements(0,size,true);
  } else {
    expressions(0,size);
    if (region==='functions') {
      const entries={};
      const helpers=parseFunctions(source,entries);
      const indices=new Map(tokens.map((token,i)=>[token.pos,i]));
      for (const fn of [...Object.values(helpers),...Object.values(entries)]) {
        const open=indices.get(fn.paramsOpen), body=indices.get(fn.bodyOpen);
        const close=pairs.get(open), finish=pairs.get(body);
        if (close===undefined || finish===undefined) continue;
        for (const arg of segments(open+1,close,[',']))
          declaration(arg.first,arg.end,finish,{argument:true,rename:false});
        statements(body+1,finish);
      }
    }
  }
  function binding(name,offset) {
    let best;
    for (const item of bindings.get(name)||[]) {
      if (item.at===offset) return item;
      if (item.start<=offset && offset<item.end && (!best || item.start>=best.start)) best=item;
    }
    return best || (formalNames.has(name)?{rename:false}:null);
  }
  // Control headers are registered after their bodies to determine their
  // lexical end. Resolve potential operands once those bindings are available.
  for (const {name,operand,global} of uncertainDeclarators) {
    if (operand!==null && ((!global && binding(text(operand),pos(operand))) || isGlobalValue(text(operand)))) continue;
    ambiguous(name,'тип или выражение');
  }
  return {
    binding, topLevelStatements, labels,
    isValueName(name,offset) { return watched.has(name) || Boolean(binding(name,offset)); },
    inLambda(offset) { return lambdas.some(({start,end})=>start<offset && offset<end); },
    isCapture(offset) { return captures.has(offset); }
  };
}

function extractFunctionBody(code, funcName) {
  if (funcName === 'setup' || funcName === 'loop') {
    const entries = {};
    parseFunctions(code, entries);
    return entries[funcName]?.body || '';
  }
  const escaped = funcName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp('void\\s+' + escaped + '\\s*\\(\\s*(?:void\\s*)?\\)\\s*\\{');
  const masked = maskNonCode(code);
  const match = masked.match(pattern);
  if (!match) return '';
  let startPos = match.index + match[0].length;
  let braceCount = 1;
  let pos = startPos;
  while (pos < code.length && braceCount > 0) {
    if (masked[pos] === '{') braceCount++;
    else if (masked[pos] === '}') braceCount--;
    pos++;
  }
  if (braceCount === 0) return code.slice(startPos, pos - 1).trim();
  return '';
}

function extractCustomFunctionBody(code, startPos) {
  const masked = maskNonCode(code);
  let braceCount = 1;
  let pos = startPos;
  while (pos < code.length && braceCount > 0) {
    if (masked[pos] === '{') braceCount++;
    else if (masked[pos] === '}') braceCount--;
    pos++;
  }
  if (braceCount === 0) return code.slice(startPos, pos - 1).trim();
  return '';
}

function extractLeadingComment(code) {
  let i = 0;
  const n = code.length;
  while (i < n && /\s/.test(code[i])) i++;
  if (i >= n) return null;
  if (code.startsWith('/*', i)) {
    const end = code.indexOf('*/', i + 2);
    const commentBody = end === -1 ? code.slice(i + 2).trim() : code.slice(i + 2, end).trim();
    return commentBody || null;
  }
  if (code.startsWith('//', i)) {
    const lines = [];
    let pos = i;
    while (pos < n) {
      const lineEnd = code.indexOf('\n', pos);
      const end = lineEnd === -1 ? n : lineEnd;
      const line = code.slice(pos, end);
      if (line.trim().startsWith('//')) {
        lines.push(line.replace(/^\s*\/\/\s*/, '').trimEnd());
        pos = end + 1;
      } else break;
    }
    const commentBody = lines.join('\n').trim();
    return commentBody || null;
  }
  return null;
}

function splitFunctionParameters(source) {
  const tokens=cppTokens(source), parts=[];
  let start=0, nesting=0, defaultValue=false;
  for (let i=0;i<tokens.length;i++) {
    const {text,pos}=tokens[i];
    if (['(','[','{'].includes(text)) nesting++;
    if ([')',']','}'].includes(text)) nesting--;
    if (nesting!==0) continue;
    if (text==='=') defaultValue=true;
    if (text==='<' && /^[A-Za-z_]\w*$/.test(tokens[i-1]?.text||'')) {
      let angle=1, inner=0, j=i+1;
      for (;j<tokens.length;j++) {
        const t=tokens[j].text;
        if (['(','[','{'].includes(t)) inner++;
        if ([')',']','}'].includes(t)) inner--;
        if (inner<0 || (!inner && ['=',';'].includes(t))) break;
        if (!inner && t==='<') angle++;
        if (!inner && t==='>' && --angle===0) break;
      }
      const next=tokens[j+1]?.text;
      const comma=tokens.slice(i+1,j).some(token=>token.text===',');
      if (angle===0 && (!defaultValue || ['(','{','::'].includes(next) || (comma && (!next || next===',')))) {
        i=j;
        continue;
      }
    }
    if (text===',') {
      parts.push(source.slice(start,pos).trim());
      start=pos+1;
      defaultValue=false;
    }
  }
  if (source.slice(start).trim()) parts.push(source.slice(start).trim());
  return parts;
}

const CPP_STRUCT_SCALAR=/^(?:bool|boolean|byte|char|short|int|long|unsigned(?:\s+(?:int|long|short|char))?|float|double|u?int(?:8|16|32)_t)$/;
const CPP_STRUCT_TYPE='(?:unsigned\\s+(?:int|long|short|char)|(?:::\\s*)?[A-Za-z_]\\w*(?:\\s*::\\s*[A-Za-z_]\\w*)*)';
const CPP_STRUCT_DECLARATOR=new RegExp('^((?:(?:const|volatile)\\s+)*('+CPP_STRUCT_TYPE+')\\s+)([\\s\\S]+)$');

function cppResolveManagedType(names,type) {
  const path=type.replace(/\s*::\s*/g,'::').replace(/^::/,'').split('::');
  let record=names.get(path[0]);
  for (const name of path.slice(1)) record=record?.nested?.get(name);
  return record;
}

function cppStructInitializer(value,type,depth=0) {
  if (depth>32 || !value) return false;
  if (value.startsWith('{') && value.endsWith('}')) {
    const body=value.slice(1,-1);
    if (!body.trim()) return true;
    const commas=cppTopLevelSeparators(body,',');
    const elements=[];
    let start=0;
    for (const end of [...commas,body.length]) {
      const element=body.slice(start,end).trim();
      if (element) elements.push(element);
      else if (end!==body.length) return false;
      start=end+1;
    }
    if (type.element)
      return elements.length<=type.length && elements.every(element=>cppStructInitializer(element,type.element,depth+1));
    if (type.members)
      return type.aggregate && elements.length<=type.members.length &&
        elements.every((element,i)=>cppStructInitializer(element,type.members[i],depth+1));
    return elements.length===1 && !elements[0].startsWith('{') &&
      cppStructInitializer(elements[0],type,depth+1);
  }
  if (type.element || type.members) return false;
  if (/^(?:true|false|'(?:[^'\\\r\n]|\\(?:x[0-9a-fA-F]+|[0-7]{1,3}|[abfnrtv?'"\\]))')$/.test(value)) return true;
  const numbers=globalThis.ino2ubiNumberLiterals;
  return !value.includes("'") && !!numbers?.isNumericLiteral(value.replace(/^([+-])\s+/, '$1'));
}

function cppStructObject(text,type) {
  const match=/^([A-Za-z_]\w*)\s*((?:\[\s*[1-9][0-9]*\s*\]\s*)*)([\s\S]*)$/.exec(text);
  if (!match || match[1]===type.name) return null;
  const lengths=Array.from(match[2].matchAll(/\d+/g),m=>Number(m[0]));
  if (lengths.length>32 || lengths.some(length=>!Number.isSafeInteger(length))) return null;
  for (const length of lengths.reverse()) type={element:type,length};
  const tail=match[3].trim();
  if (tail && ((!tail.startsWith('=') && !tail.startsWith('{')) ||
      !cppStructInitializer(tail.replace(/^=\s*/,''),type))) return null;
  return {name:match[1],type,initialized:!!tail};
}

// Keep the original declaration. Only record the local identifiers which
// the UUID emitter must leave alone, and the members needed to check braces.
function cppSimpleStruct(declaration,globals) {
  const protectedOffsets=new Set();
  const fieldNames=new Set();
  function struct(text,offset,parents) {
    const head=/^(typedef\s+)?struct(?:\s+([A-Za-z_]\w*))?\s*\{/.exec(text);
    if (!head || parents.length>=32 || (parents.length && head[1]) || (!head[1] && !head[2])) return null;
    // Find the closing brace of the definition independently of an inline object's initializer.
    const plain=maskNonCode(text);
    let close=head[0].length, depth=1;
    for (;close<plain.length && depth;close++) {
      if (plain[close]==='{') depth++;
      if (plain[close]==='}') depth--;
    }
    if (depth || !text.endsWith(';') || plain.includes('#')) return null;
    const rawTail=text.slice(close,-1);
    const tail=rawTail.trimStart().trimEnd();
    if (head[1] && (!/^[A-Za-z_]\w*$/.test(tail) || (head[2] && head[2]!==tail))) return null;
    const record={name:head[2]||tail,fields:new Set(),nested:new Map(),members:[],aggregate:true,protectedOffsets};
    const body=text.slice(head[0].length,close-1);
    let start=0;
    function member(object,position) {
      if (!object || object.name===record.name || record.fields.has(object.name)) return false;
      record.fields.add(object.name);
      fieldNames.add(object.name);
      protectedOffsets.add(position);
      record.members.push(object.type);
      if (object.initialized) record.aggregate=false;
      return true;
    }
    for (const end of cppTopLevelSeparators(body,';')) {
      const raw=body.slice(start,end);
      const part=raw.trim();
      const position=offset+head[0].length+start+raw.search(/\S/);
      start=end+1;
      if (/^struct\b/.test(part)) {
        const child=struct(part+';',position,[record,...parents]);
        if (!child || child.name===record.name || record.fields.has(child.name) ||
            (child.inline && !member(child.inline,child.objectPosition))) return null;
        record.nested.set(child.name,child);
        record.fields.add(child.name);
        fieldNames.add(child.name);
        continue;
      }
      const field=CPP_STRUCT_DECLARATOR.exec(part);
      if (!field) return null;
      const [,prefix,typeText,decl]=field;
      let type=CPP_STRUCT_SCALAR.test(typeText)?{}:null;
      if (!type && !typeText.startsWith('::')) {
        const root=typeText.split('::')[0].trim();
        for (const scope of [record,...parents]) {
          const enclosing=scope.name===root;
          const path=enclosing?new Map([[root,scope]]):scope.nested;
          if (enclosing || path.has(root) || scope.fields.has(root)) {
            type=cppResolveManagedType(path,typeText);
            if (!type) return null;
            if (!enclosing || scope!==(parents.at(-1)||record))
              protectedOffsets.add(position+prefix.lastIndexOf(typeText));
            break;
          }
        }
      }
      type=type || cppResolveManagedType(globals,typeText);
      if (!type || type===record || parents.includes(type) || type.values || type.methods ||
          !member(cppStructObject(decl,type),position+prefix.length)) return null;
    }
    if (body.slice(start).trim()) return null;
    if (parents.length) protectedOffsets.add(offset+head[0].indexOf(head[2],head[0].indexOf('struct')+6));
    if (!head[1] && tail) {
      record.inline=cppStructObject(tail,record);
      if (!record.inline || record.fields.has(record.inline.name)) return null;
      record.object=record.inline.name;
      record.objectPosition=offset+close+rawTail.length-rawTail.trimStart().length;
    }
    return record;
  }
  const text=maskComments(String(declaration));
  const offset=text.search(/\S/);
  if (offset===-1) return null;
  const record=struct(text.trim(),offset,[]);
  if (record) record.fields=fieldNames;
  return record;
}

// Named enums with literal integer values or references to earlier enumerators.
function cppSimpleEnum(declaration) {
  const text=maskComments(String(declaration)).trim();
  const m=/^enum\s+(?:(class|struct)\s+)?([A-Za-z_]\w*)\s*(?::\s*(bool|char|short|int|long|unsigned(?:\s+(?:char|short|int|long))?|u?int(?:8|16|32|64)_t))?\s*\{([^{}#]*)\}\s*;$/.exec(text);
  if (!m) return null;
  const [,scope,name,,body]=m, values=new Set();
  const parts=body.split(',');
  if (!parts[parts.length-1].trim()) parts.pop();
  for (const part of parts) {
    const item=/^\s*([A-Za-z_]\w*)\s*(?:=\s*([+-]?(?:0[xX][0-9a-fA-F]+|0[bB][01]+|[0-9]+)[uUlL]*|[A-Za-z_]\w*))?\s*$/.exec(part);
    if (!item || values.has(item[1]) || item[1]===name || (item[2] && /^[A-Za-z_]/.test(item[2]) && !values.has(item[2]))) return null;
    values.add(item[1]);
  }
  return values.size?{name,scoped:Boolean(scope),values,fields:scope?values:new Set()}:null;
}
// Verified virtual-method signatures of the Arduino-ESP32 2.0.17 BLE library.
// Limit inheritance to these library callbacks; arbitrary base classes still need
// their own name resolution. Parameter types below exclude the argument name.
const CPP_BLE_CALLBACKS = {
  BLEAdvertisedDeviceCallbacks: {
    headers:['BLEDevice.h','BLEAdvertisedDevice.h','BLEScan.h'],
    methods:{onResult:['BLEAdvertisedDevice']}
  },
  BLEServerCallbacks: {
    headers:['BLEDevice.h','BLEServer.h'],
    methods:{onConnect:['BLEServer *','BLEServer *,esp_ble_gatts_cb_param_t *'],
      onDisconnect:['BLEServer *','BLEServer *,esp_ble_gatts_cb_param_t *'],
      onMtuChanged:['BLEServer *,esp_ble_gatts_cb_param_t *']}
  },
  BLECharacteristicCallbacks: {
    headers:['BLEDevice.h','BLEServer.h','BLECharacteristic.h'],
    methods:{onRead:['BLECharacteristic *','BLECharacteristic *,esp_ble_gatts_cb_param_t *'],
      onWrite:['BLECharacteristic *','BLECharacteristic *,esp_ble_gatts_cb_param_t *'],
      onNotify:['BLECharacteristic *']},
    inherited:['onStatus','Status','SUCCESS_INDICATE','SUCCESS_NOTIFY','ERROR_INDICATE_DISABLED',
      'ERROR_NOTIFY_DISABLED','ERROR_GATT','ERROR_NO_CLIENT','ERROR_INDICATE_TIMEOUT','ERROR_INDICATE_FAILURE']
  }
};

// Named, self-contained classes. Keep offsets for the existing UUID emitter
// so method parameters are protected only in their own method.
function cppSimpleClass(declaration, headers=new Set(), macroNames=new Set()) {
  if (!/^\s*class\b/.test(declaration) || cppDirectives(declaration).length) return null;
  const tokens=cppTokens(declaration), text=i=>tokens[i]?.text || '';
  const identifier=/^[A-Za-z_]\w*$/;
  const name=text(1);
  if (!identifier.test(name)) return null;
  let opening=2, bleBase, callback;
  if (text(2)===':') {
    bleBase=text(4);
    callback=Object.hasOwn(CPP_BLE_CALLBACKS,bleBase)?CPP_BLE_CALLBACKS[bleBase]:undefined;
    if (text(3)!=='public'||!callback||!callback.headers.some(header=>headers.has(header))||
        macroNames.has(bleBase)||text(5)!=='{') return null;
    opening=5;
  }
  if (text(opening)!=='{') return null;
  const pairs=new Map(), stack=[];
  const ends=new Map([['(',')'],['{','}'],['[',']']]);
  for (let i=opening;i<tokens.length;i++) {
    if (ends.has(text(i))) stack.push(i);
    else if ([')','}',']'].includes(text(i))) {
      const open=stack.pop();
      if (ends.get(text(open))!==text(i)) return null;
      pairs.set(open,i);
    }
  }
  const end=pairs.get(opening);
  if (end===undefined || stack.length) return null;
  const trailer=tokens.slice(end+1).map(token=>token.text);
  const object=trailer.length===2 && identifier.test(trailer[0]) ? trailer[0] : undefined;
  if ((object ? trailer[1]!==';' || object===name : trailer.length!==1 || trailer[0]!==';')) return null;
  const scalar='(?:bool|boolean|byte|char|short|int|long|unsigned(?: (?:int|long|short|char))?|float|double|u?int(?:8|16|32)_t)';
  const qualifiers='(?:(?:const|volatile) )*';
  const memberType=qualifiers+'(?:'+scalar+'|'+name+')';
  const fieldHead=new RegExp('^'+qualifiers+scalar+' ([A-Za-z_]\\w*)$');
  const methodHead=new RegExp('^(?:void|'+memberType+'(?: [&*])?) ([A-Za-z_]\\w*)$');
  const parameter=new RegExp('^'+memberType+'(?: [&*])? ([A-Za-z_]\\w*)$');
  const inherited=callback?[...Object.keys(callback.methods),...(callback.inherited||[])]:[];
  const fields=new Set(inherited), methods=[], dataFields=new Set(), methodNames=new Set(inherited), initializers=[];
  const implemented=new Set();
  // Constructs needing another name resolver or bindings not proved by
  // cppLocalBindings are out of scope here.
  const unsupported=/^(?:class|struct|union|enum|using|typedef|template|friend|static|thread_local|extern|asm|decltype|auto|goto|\[)$/;
  const simpleRange=(start,stop)=>!tokens.slice(start,stop).some(token=>unsupported.test(token.text));
  const words=(start,stop)=>tokens.slice(start,stop).map(token=>token.text).join(' ');
  for (let i=opening+1;i<end;) {
    if (text(i)===';') { i++; continue; }
    if (/^(?:public|private|protected)$/.test(text(i)) && text(i+1)===':') { i+=2; continue; }
    let head=i;
    while (head<end && !['(','=','{',';'].includes(text(head))) head++;
    const prefix=words(i,head);
    if (text(head)!=='(') {
      const field=fieldHead.exec(prefix)?.[1];
      if (!field || field===name || fields.has(field) || methodNames.has(field)) return null;
      let stop=head;
      if (text(head)==='{') stop=(pairs.get(head) ?? end)+1;
      else if (text(head)==='=') {
        for (stop++; stop<end && ![';',','].includes(text(stop)); stop++)
          if (pairs.has(stop)) stop=pairs.get(stop);
      }
      if (text(stop)!==';' || !simpleRange(head,stop)) return null;
      fields.add(field); dataFields.add(field);
      i=stop+1;
      continue;
    }
    const constructor=prefix===name || prefix==='explicit '+name;
    const method=constructor ? name : callback?/^(?:virtual )?void ([A-Za-z_]\w*)$/.exec(prefix)?.[1]:methodHead.exec(prefix)?.[1];
    if (!method || (!constructor && (method===name || dataFields.has(method)))) return null;
    if (callback&&(constructor||!Object.hasOwn(callback.methods,method))) return null;
    if (!constructor) { fields.add(method); methodNames.add(method); }
    const close=pairs.get(head);
    if (close===undefined) return null;
    const names=new Set(), signature=[];
    if (close!==head+1 && words(head+1,close)!=='void') {
      let start=head+1;
      for (let j=start;j<=close;j++) {
        if (text(j)!==',' && j!==close) continue;
        const arg=callback?(identifier.test(text(j-1))?text(j-1):undefined):parameter.exec(words(start,j))?.[1];
        if (callback) signature.push(words(start,j-1));
        if (!arg || arg===name || names.has(arg)) return null;
        names.add(arg);
        start=j+1;
      }
    }
    if (callback) {
      if (!callback.methods[method].includes(signature.join(','))) return null;
      if (signature.some(type=>type.split(' ').some(token=>macroNames.has(token)))) return null;
      implemented.add(method);
    }
    let body=close+1;
    if (!constructor && !callback && text(body)==='const') body++;
    if (text(body)==='noexcept') body++;
    if (callback&&text(body)==='override') body++;
    if (constructor && text(body)===':') {
      const members=new Set();
      do {
        const field=text(++body), open=++body;
        const finish=pairs.get(open);
        if (!identifier.test(field) || members.has(field) || !['(','{'].includes(text(open)) ||
            finish===undefined || !simpleRange(open+1,finish)) return null;
        members.add(field);
        initializers.push(field);
        body=finish+1;
      } while (text(body)===',');
    }
    const finish=pairs.get(body);
    if (text(body)!=='{' || finish===undefined || !simpleRange(body+1,finish)) return null;
    methods.push({params:tokens[head].pos, body:tokens[body].pos+1, end:tokens[finish].pos, names});
    i=finish+1;
  }
  if (!initializers.every(field=>dataFields.has(field))) return null;
  if (bleBase==='BLEAdvertisedDeviceCallbacks'&&!implemented.has('onResult')) return null;
  return {name,object,fields,methods,...(bleBase&&{bleBase})};
}

// Parenthesized global construction is accepted only with unmistakable
// scalar literals, so a function declaration cannot be tagged as an object.
function cppClassObject(declaration,name) {
  const text=maskComments(declaration).trim();
  const m=new RegExp('^'+name+'\\s+([A-Za-z_]\\w*)\\s*(?:\\(([\\s\\S]*)\\)|\\{([\\s\\S]*)\\})?\\s*;$').exec(text);
  if (!m || m[1]===name || (m[2]!==undefined && !m[2].trim())) return null;
  const values=m[2] ?? m[3] ?? '';
  const literal=/^(?:true|false|'(?:[^'\\]|\\.)'|[+-]?(?:0[xX][\da-fA-F]+|0[bB][01]+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)[uUlLfF]*)$/;
  return splitFunctionParameters(values).every(value=>literal.test(value)) ? m[1] : null;
}

function cppManagedDeclarations(parsed) {
  const records=new Map(), names=new Map(), objects=new Map(), aliases=new Set();
  const headers=new Set((parsed.global_includes||[]).map(line=>/^#\s*include\s*<([^>]+)>/.exec(line)?.[1]));
  const macroNames=new Set((parsed.defines||[]).map(def=>def.name));
  for (const entry of parsed.extra_declarations||[]) {
    const raw=typeof entry==='string'?entry:(entry.code||entry.text||'');
    const record=cppSimpleStruct(raw,names)||cppSimpleEnum(raw)||cppSimpleClass(raw,headers,macroNames);
    if (record) {
      records.set(raw,record);
      names.set(record.name,record);
      continue;
    }
    const alias=cppTypeAlias(raw);
    if (alias) {
      const target=cppResolveManagedType(names,alias.type);
      if (target) {
        names.set(alias.name,target);
        aliases.add(raw);
      }
      continue;
    }
    const decl=CPP_STRUCT_DECLARATOR.exec(maskComments(raw).trim());
    if (!decl || !decl[3].endsWith(';') || /^(?:const|volatile)\s/.test(decl[1])) continue;
    const type=cppResolveManagedType(names,decl[2]);
    const object=type?.members && cppStructObject(decl[3].slice(0,-1).trimEnd(),type);
    if (object) objects.set(raw,object);
  }
  return {records,names,objects,aliases};
}

// Only mask complete declarations which were actually retained by the parser.
function cppSupportedStructSource(source, managed) {
  const text=maskCppDirectives(maskNonCode(source),cppDirectives(source));
  const supported=new Set([...managed.records.keys(),...managed.objects.keys()].map(x=>maskNonCode(x).trim()));
  if (!supported.size) return text;
  let result=text;
  for (const [statement,start] of splitStatements(text)) {
    if (!supported.has(statement.trim()+';')) continue;
    const offset=text.indexOf(statement,start);
    result=result.slice(0,offset)+result.slice(offset,offset+statement.length).replace(/[^\r\n]/g,' ')+result.slice(offset+statement.length);
  }
  return result;
}

function cppTypeAlias(declaration) {
  const masked=maskNonCode(declaration).trim();
  const using=masked.match(/^using\s+([A-Za-z_]\w*)\s*=\s*([\w\s:<>,*[\]&]+);$/);
  if (using) return {name:using[1],type:using[2].trim()};
  const typedef=masked.match(/^typedef\s+([\w\s:<>,*&]+?)\b([A-Za-z_]\w*)\s*;$/);
  return typedef && typedef[1].trim() && splitFunctionParameters(typedef[1]+typedef[2]).length===1
    ? {name:typedef[2],type:typedef[1].trim()} : null;
}

function cppSignatureKey(params,aliases=new Map()) {
  return parseFunctionParams(params).map(({type})=>{
    let result=type.trim(), depth=0;
    const removeValueQualifiers=value=>/[&*[\]()]/.test(value)?value:value.replace(/\b(?:const|volatile)\b/g,'').trim();
    result=removeValueQualifiers(result);
    while (aliases.has(result) && depth++<aliases.size) result=aliases.get(result);
    result=removeValueQualifiers(result).replace(/\s+/g,' ')
      .replace(/^signed(?: int)?$/,'int').replace(/^unsigned(?: int)?$/,'unsigned int')
      .replace(/^(short|long|long long) int$/,'$1').replace(/^boolean$/,'bool').replace(/^byte$/,'uint8_t');
    return result.replace(/\s+/g,'');
  }).join(',');
}

function parseFunctionParams(paramsStr) {
  if (!paramsStr || !paramsStr.trim() || paramsStr.trim() === 'void') return [];
  // Split only outside nested calls, templates, braces and quoted values.
  const params = [];
  splitFunctionParameters(paramsStr).forEach((part, index) => {
    let param = part.trim();
    if (!param) return;
    const defaultPos = findParameterDefault(param);
    if (defaultPos !== -1) param = param.slice(0, defaultPos).trim();
    const arrayMatch = param.match(/(\[[^\]]*\])\s*$/);
    const arraySuffix = arrayMatch ? arrayMatch[1] : '';
    if (arrayMatch) param = param.slice(0, arrayMatch.index).trimEnd();
    const pointer=param.match(/\(\s*([*&]+)\s*([A-Za-z_]\w*)\s*\)/);
    if (pointer) {
      params.push({type:param.replace(pointer[0],'('+pointer[1]+')')+arraySuffix,name:pointer[2]});
      return;
    }
    const nameMatch=param.match(/\b([A-Za-z_]\w*)\s*$/);
    const prefix=nameMatch?param.slice(0,nameMatch.index).trim():'';
    const unnamed=!prefix || /::$/.test(prefix) || /^(?:(?:const|volatile)\s*)+$/.test(prefix) ||
      /^(?:const|volatile|unsigned|signed|short|long|int|char|double|bool)(?:\s+(?:const|volatile|unsigned|signed|short|long|int|char|double|bool))*$/.test(param) ||
      /^(?:const|volatile)$/.test(nameMatch?.[1]||'');
    params.push({type:(unnamed?param:prefix)+arraySuffix,name:unnamed?'_arg'+(index+1):nameMatch[1]});
  });
  return params;
}

function findParameterDefault(text) {
  return cppTopLevelSeparators(text, '=')[0] ?? -1;
}

function parseFunctions(code, entries = {}) {
  const masked = maskNonCode(code);
  // Preprocessor directives are not function declarations.
  const structural = code.includes('#')?maskCppDirectives(masked,cppDirectives(code)):masked;
  const functions = {};
  let segmentStart = 0;
  const firstSystemFunc = structural.search(/\bvoid\s+(?:setup|loop)\s*\(/);
  let depth = 0;
  let i = 0;
  while (i < structural.length) {
    const ch = structural[i];
    if (ch === '{' && depth === 0) {
      const declaration = structural.slice(segmentStart, i);
      const m = declaration.match(/^\s*([\s\S]*?)\b([A-Za-z_]\w*)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*(?:noexcept\s*)?$/);
      if (m) {
        const returnType = m[1].trim().replace(/\s+/g, ' ');
        const name = m[2];
        if (returnType && /^[A-Za-z_][\w\s:<>,*&]*$/.test(returnType) &&
            !/\b(?:if|for|while|switch|else|return|new)\b/.test(returnType)) {
          let nesting = 1, j = i + 1;
          while (j < structural.length && nesting) {
            if (structural[j] === '{') nesting++;
            else if (structural[j] === '}') nesting--;
            j++;
          }
          if (nesting) break;
          const open = declaration.indexOf('(', m[1].length + name.length);
          const signatureParams = code.slice(segmentStart + open + 1, segmentStart + open + 1 + m[3].length).trim();
          const info = {
            name,
            return_type: returnType,
            params: signatureParams,
            parsed_params: parseFunctionParams(signatureParams),
            suffix: /\bnoexcept\s*$/.test(declaration) ? ' noexcept' : '',
            body: code.slice(i + 1, j - 1).trim(),
            paramsOpen: segmentStart + open,
            bodyOpen: i,
            location: firstSystemFunc < 0 || segmentStart < firstSystemFunc ? 'до setup/loop' : 'после loop',
            start: segmentStart + declaration.search(/\S/),
            end: j
          };
          if ((name === 'setup' || name === 'loop') && returnType === 'void' && /^(?:void)?$/.test(m[3].trim())) {
            if (!entries[name]) entries[name] = info;
          } else {
            let key = name, idx = 2;
            while (Object.prototype.hasOwnProperty.call(functions, key)) key = name + '#' + idx++;
            functions[key] = info;
          }
          // Never parse declarations within a function as separate globals.
          i = j;
          segmentStart = i;
          continue;
        }
      }
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth = Math.max(0, depth - 1);
      if (depth === 0) segmentStart = i + 1;
    } else if (ch === ';' && depth === 0) segmentStart = i + 1;
    i++;
  }
  return functions;
}

function cppTopLevelSeparators(source, delimiter) {
  const masked = maskNonCode(source), positions = [];
  let paren = 0, bracket = 0, brace = 0;
  for (let i = 0; i < masked.length; i++) {
    const ch = masked[i];
    if (ch === '(') paren++;
    else if (ch === ')') paren = Math.max(paren - 1, 0);
    else if (ch === '[') bracket++;
    else if (ch === ']') bracket = Math.max(bracket - 1, 0);
    else if (ch === '{') brace++;
    else if (ch === '}') brace = Math.max(brace - 1, 0);
    if (ch === delimiter && !paren && !bracket && !brace) positions.push(i);
  }
  return positions;
}

function splitTopLevel(text, delimiter) {
  let start = 0;
  return [...cppTopLevelSeparators(text, delimiter), text.length].map(end=>{
    const part = text.slice(start, end).trim();
    start = end + 1;
    return part;
  }).filter(Boolean);
}

function splitInitializer(decl) {
  const idx = findParameterDefault(decl);
  return idx < 0 ? [decl.trim(), null] : [decl.slice(0, idx).trim(), decl.slice(idx + 1).trim() || null];
}

function splitStatements(text) {
  let start = 0;
  return cppTopLevelSeparators(text, ';').map(end=>{
    const item = [text.slice(start, end).trim(), start];
    start = end + 1;
    return item;
  }).filter(([statement])=>statement);
}

// Only a single unsized const char array with a narrow raw string initializer
// may retain its compiler-inferred bound. Adjacent narrow strings are allowed.
function cppInferredRawCharArray(declaration) {
  const source = maskComments(declaration).trimStart();
  const head = /^(?:static\s+)?const\s+char\s+(?:PROGMEM\s+)?([A-Za-z_]\w*)\s*\[\s*\]\s*(?:PROGMEM\s*)?=/.exec(source);
  if (!head) return null;
  const initializer = source.slice(head[0].length);
  const tokens = Array.from(cppLexemes(initializer));
  if (tokens.pop()?.text !== ';' || !tokens.some(token=>token.kind === 'raw')) return null;
  return tokens.every(({text,kind,pos})=>kind === 'raw'
    ? /^(?:u8)?R"/.test(text) && cppRawLiteralAt(initializer,pos).closed
    : kind === 'literal' && /^(?:u8)?"/.test(text)) ? head[1] : null;
}

// Narrow string-literal pointer arrays only. Keep the full C++ declaration;
// no FLProg scalar mapping, inferred bound or pointer ownership conversion.
function cppStringPointerArray(declaration) {
  const source = maskComments(String(declaration)).trim();
  const head = /^(?:static\s+)?const\s+char\s*\*\s*(?:const\s+)?([A-Za-z_]\w*)\s*\[\s*([0-9]*)\s*\]\s*=\s*\{/.exec(source);
  if (!head) return null;
  const tokens = [...cppLexemes(source.slice(head[0].length))];
  if (tokens.pop()?.text !== ';' || tokens.pop()?.text !== '}') return null;
  let count = 0, inElement = false;
  for (const token of tokens) {
    if (token.kind === 'literal' && /^(?:u8)?"/.test(token.text)) {
      if (!inElement) count++;
      inElement = true;
    } else if (token.text === ',' && inElement) inElement = false;
    else return null;
  }
  if (!count) return null;
  if (head[2] && (!/^[1-9][0-9]*$/.test(head[2]) || BigInt(head[2]) < BigInt(count) || BigInt(head[2]) > 0xffffffffn)) return null;
  return head[1];
}

function parseGlobalSection(section) {
  const fullCopy = /^\s*\/\/ INO2UBI_FULL_COPY\s*$/m.test(section);
  const directives=cppDirectives(section);
  const globalIncludes=directives.filter(d=>d.depth===0 && d.kind==='include')
    .map(d=>d.raw.replace(/^#[ \t]*include\b/,'#include'));

  function inferDefineType(value) {
    if (!value) return 'String';
    const s = value.trim();
    if (/^"(?:[^"\\]|\\.)*"$/.test(s) || /^'(?:[^'\\]|\\.)*'$/.test(s)) return 'String';
    if (/^(true|false)$/i.test(s)) return 'boolean';
    if (/^[+-]?(?:0[xX][0-9a-fA-F]+|0[bB][01]+|[0-9]+)[uUlL]*$/.test(s)) return 'long';
    if (/^[+-]?(?:(?:[0-9]+\.[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?|[0-9]+[eE][+-]?[0-9]+)[fF]?$/.test(s)) return 'float';
    return 'String'; // macro expression / symbolic constant is not a numeric default
  }

  // Parameter metadata in the trailing role comment:
  // float value = 1.0f; // par: Русское название | description: Подробное пояснение
  // For radio parameters, choices and description may appear in either order.
  const visibility = new Map();
  function visibilityComment(line, name, role) {
    const pieces = line.split(/\s*\|\s*(?=visible\s*:)/i);
    if (pieces.length === 1) return line;
    if (pieces.length !== 2 || !['input','output','parameter'].includes(role))
      throw new Error('visible: недопустимая аннотация для '+name);
    const tail = pieces[1].split(/\s*\|\s*(?=(?:description|choices)\s*:)/i);
    const comparison = /^visible\s*:\s*([A-Za-z_]\w*)\s*(>=|<=|==|!=|>|<)\s*(.+?)\s*$/i.exec(tail.shift());
    if (!comparison) throw new Error('visible: неверное сравнение для '+name);
    visibility.set(name,{parameter:comparison[1],operator:comparison[2],literal:comparison[3]});
    return [pieces[0],...tail].join(' | ');
  }
  function parameterMetadata(line) {
    const match = String(line || '').match(/^\/\/\s*(?:par|parameter)\b\s*(?::|[-–—])\s*(.*)$/i);
    if (!match) return {alias:'', description:'', choices:null};
    const fragments = match[1].split(/\s*\|\s*(?=(?:choices|description)\s*:)/i);
    const alias = fragments.shift().trim();
    let description = '';
    let choices = null;
    for (const fragment of fragments) {
      const meta = fragment.match(/^\s*(choices|description)\s*:\s*([\s\S]*)$/i);
      if (!meta) continue;
      if (meta[1].toLowerCase() === 'description') {
        description = meta[2].trim();
      } else {
        const entries = meta[2].split(';').map(x => x.trim()).filter(Boolean);
        if (entries.length < 2) throw new Error('Список choices должен содержать минимум два варианта.');
        choices = entries.map(entry => {
          const pair = entry.match(/^([^=]+)=(.+)$/);
          if (!pair) throw new Error('Неверный вариант choices: ' + entry + '. Используйте значение=Подпись.');
          return {value:pair[1].trim(), label:pair[2].trim()};
        });
      }
    }
    return {alias, description, choices};
  }
  function parameterChoices(line) {
    return parameterMetadata(line).choices;
  }
  function parameterDescription(line) {
    return parameterMetadata(line).description;
  }
  function roleLabel(line, role) {
    if (role === 'parameter') return parameterMetadata(line).alias;
    const token = role === 'input' ? '(?:in|input)' : role === 'output' ? '(?:out|output)' : null;
    if (!token) return undefined;
    const match = line.match(new RegExp('^\\/\\/\\s*' + token + '\\b\\s*(?::|[-–—])\\s*(.*)$', 'i'));
    // A bare role marker uses the C++ name. An explicit empty label is
    // meaningful for Professional contacts. Keep the legacy nonempty alias rules.
    if (!match) return undefined;
    const candidate = (fullCopy ? match[1].split(/\s*\|\s*description\s*:/i)[0] : match[1]).trim();
    return fullCopy || candidate === '' || /^[A-Za-z_][A-Za-z_0-9]*$/.test(candidate) ? candidate : undefined;
  }

  const defines = [];
  for (const directive of directives) {
    if (directive.kind!=='define' || directive.depth!==0) continue;
    const macro=cppMacroDefinition(directive.raw);
    if (!macro) continue;
    const {name,parameters,value}=macro;
    // Only a real trailing line comment can declare converter metadata.
    let annotation;
    maskComments(directive.source,index=>{ if (annotation===undefined) annotation=index; });
    let line=annotation===undefined?'':directive.source.slice(annotation);
    const role=/^\/\/\s*(?:par|parameter)\b/i.test(line)?'parameter':'global';
    if (parameters && /\|\s*visible\s*:/i.test(line)) throw new Error('visible: требуется скалярный параметр: '+name);
    line=visibilityComment(line,name,role);
    const storedValue=parameters ? directive.raw.replace(/^#[ \t]*define[ \t]+\w+/,'').trim() : value;
    defines.push({name,value:storedValue,role,type:inferDefineType(storedValue),alias:roleLabel(line,role)||name,
      raw:directive.raw,choices:role==='parameter'?parameterChoices(line):null,
      description:role==='parameter'?parameterDescription(line):'',position:directive.position});
  }

  const variables = {};
  const extraDeclarations = [];
  const staticDeclarations = [];
  // Preserve declaration order independently from the editable variables map.
  // Each entry identifies a parsed item without duplicating its editable value.
  const declarationOrder = [];

  function normalizeType(typeName) {
    return typeName.trim().replace(/\s+/g, ' ');
  }

  const lineComments = new Map();
  const maskedSection=maskCppDirectives(maskComments(section, position => {
    const newline = section.indexOf('\n', position);
    const end = newline === -1 ? section.length : newline;
    lineComments.set(end, section.slice(position, end));
  }),directives);

  for (const [statement, startIdx] of splitStatements(maskedSection)) {
    const stmt = statement.trim();
    if (!stmt || stmt.startsWith('#')) continue;
    const anchorIdx = maskedSection.indexOf(statement, startIdx);
    // A role marker must start the actual line comment on the declaration's line.
    let lineEnd = section.indexOf('\n', anchorIdx);
    if (lineEnd === -1) lineEnd = section.length;
    const lineText = lineComments.get(lineEnd) || '';
    if (cppStringPointerArray(stmt + ';')) {
      if (/\|\s*visible\s*:/i.test(lineText)) throw new Error('visible: требуется скалярное объявление: '+stmt);
      const index = staticDeclarations.push(stmt + ';') - 1;
      declarationOrder.push({kind:'static', index, position:anchorIdx});
      continue;
    }
    // Прототипы функций и объявления объектов вида Type Name(args);
    // Раньше мы их просто пропускали, теперь сохраняем как extra_declarations,
    // чтобы, например, строки вида "U8G2_ST7920_128X64_1_HW_SPI u8g2(...);" попадали в блок declare.
    if (/\w+\s*\([\s\S]*\)\s*(?:noexcept\s*)?$/.test(stmt) && findParameterDefault(stmt) === -1) {
      if (/\|\s*visible\s*:/i.test(lineText)) throw new Error('visible: требуется скалярное объявление: '+stmt);
      const index = extraDeclarations.push(stmt + ';') - 1;
      declarationOrder.push({kind:'extra', index, position:anchorIdx});
      continue;
    }


    // Автоопределение роли переменной по комментарию на той же строке:
    // // in, // out, // par
    let role = 'variable';
    if (/^\/\/\s*(?:in|input)(?=\s*([:\-–—]|\|\s*visible\s*:|$))/i.test(lineText)) role = 'input';
    else if (/^\/\/\s*(?:out|output)(?=\s*([:\-–—]|\|\s*visible\s*:|$))/i.test(lineText)) role = 'output';
    else if (/^\/\/\s*(?:par|parameter)(?=\s*([:\-–—]|\|\s*visible\s*:|$))/i.test(lineText)) role = 'parameter';

    const qualifiers = stmt.match(/^\s*((?:(?:static|const|volatile)\s+)+)/);
    let qualifierText = qualifiers ? qualifiers[1].trim().replace(/\s+/g, ' ') + ' ' : '';
    const stmtNoQual = qualifiers ? stmt.slice(qualifiers[0].length) : stmt;
    const isStatic = /^\s*static\b/.test(stmt);

    const primitiveMatch = stmtNoQual.match(PRIMITIVE_TYPE_REGEX);
    if (primitiveMatch) {
      const varType = normalizeType(primitiveMatch[1]);
      let decls = primitiveMatch[2].trim();
      // C++ allows qualifiers after the type: `int volatile flag;`, `unsigned long const N = 5;`.
      // They apply to every declarator of the list and must not be lost (a lost `volatile`
      // lets the compiler cache an ISR-shared flag), so move them into the qualifier prefix.
      const trailing = decls.match(/^((?:(?:const|volatile)\s+)+)/);
      if (trailing) {
        const merged = [];
        for (const word of (qualifierText + trailing[1]).trim().split(/\s+/))
          if (!merged.includes(word)) merged.push(word);
        qualifierText = merged.join(' ') + ' ';
        decls = decls.slice(trailing[0].length).trim();
      }
      // A C array must remain a global C declaration. It cannot be converted
      // to a FLProg scalar variable or its [size] and initializer are lost.
      // Keep the legacy static_declarations field for saved-project compatibility;
      // it now also carries non-static C arrays.
      splitFunctionParameters(decls).forEach(decl => {
        const one = (decl || '').trim();
        if (!one) return;
        const [namePart, valuePart] = splitInitializer(one);
        if (isStatic || /\[[^\]]*\]/.test(namePart) || /^[A-Za-z_]\w*\s*\{/.test(namePart)) {
          if (/\|\s*visible\s*:/i.test(lineText)) throw new Error('visible: требуется скалярное объявление: '+one);
          const index = staticDeclarations.push(qualifierText + varType + ' ' + one + ';') - 1;
          declarationOrder.push({kind:'static', index, position:anchorIdx});
          return;
        }
        const nameMatch = namePart.match(/[A-Za-z_][A-Za-z0-9_]*/g);
        const varName = nameMatch ? nameMatch[nameMatch.length - 1] : null;
        if (!varName) return;
        declarationOrder.push({kind:'variable', name:varName, position:anchorIdx});
        const metadataLine=visibilityComment(lineText,varName,role);
        variables[varName] = {
          type: varType,
          default: valuePart,
          role,
          qualifiers: qualifierText.trim(),
          alias: role === 'parameter' ? (roleLabel(metadataLine, role) || varName) : (roleLabel(metadataLine, role) ?? varName),
          choices: role === 'parameter' ? parameterChoices(metadataLine) : null,
          description: role === 'parameter' ? parameterDescription(metadataLine) : fullCopy ?
            (lineText.match(/\|\s*description\s*:\s*(.*)$/i)?.[1] || '') : '',
          position: anchorIdx
        };
      });
      continue;
    }
    if (/\|\s*visible\s*:/i.test(lineText)) throw new Error('visible: требуется поддерживаемое скалярное объявление: '+stmt);
    // A template argument list may contain commas and spaces: `std::array<int, 3> arr;`,
    // `std::map<int, String> m;`. Without allowing them such an object was dropped silently.
    if (/^[A-Za-z_][A-Za-z0-9_:]*(?:\s*<[^;{}]*>)?\s+.+$/s.test(stmt)) {
      const index = extraDeclarations.push(stmt + ';') - 1;
      declarationOrder.push({kind:'extra', index, position:anchorIdx});
    }
  }

  const conditions=[];
  const lookup=name=>Object.hasOwn(variables,name)?variables[name]:defines.find(info=>info.name===name);
  for (const [name,{parameter,operator,literal}] of visibility) {
    const controller=lookup(parameter);
    if (controller?.role!=='parameter' || visibility.has(parameter))
      throw new Error(`visible: ${name}: управляющий параметр ${parameter} должен существовать и быть безусловным.`);
    const operand=window.ino2ubiProfessional?.conditionOperandOptions(controller.type);
    if (!operand?.operators.includes(operator))
      throw new Error(`visible: ${name}: оператор ${operator} недоступен для типа ${controller.type}.`);
    let value=literal;
    if (operand.kind==='number' && !/^[+-]?\d+$/.test(literal) ||
        operand.kind==='boolean' && !/^(true|false|0|1)$/.test(literal))
      throw new Error(`visible: ${name}: неверное значение ${literal} для ${controller.type}.`);
    if (operand.kind==='string' || operand.kind==='char') {
      const match=/^(["'])([^"'\\]*)\1$/.exec(literal);
      if (!match || operand.kind==='char' && match[2].length!==1)
        throw new Error(`visible: ${name}: требуется строковый или символьный литерал.`);
      value=match[2];
    }
    if (operand.kind==='number') {
      try { window.ino2ubiProfessional.validateParameterDefault(parameter,{type:controller.type,default:value}); }
      catch (error) { throw new Error(`visible: ${name}: ${error.message}`); }
    }
    const condition=`visible: ${parameter} ${operator} ${literal}`;
    if (!conditions.some(item=>item.name===condition))
      conditions.push({name:condition,parts:[{parameter,operator,value}],fromIno:true});
    Object.assign(lookup(name),{conditionType:'true',condition});
  }
  return [variables, globalIncludes, defines, extraDeclarations, staticDeclarations, declarationOrder, conditions];
}

function parseArduinoCode(code) {
  const leadingComment = extractLeadingComment(code);
  const entries = {};
  const functions = parseFunctions(code, entries);
  let declarationsOnly = code;
  // Keep all top-level declarations, including those between and after Arduino's entry points.
  for (const {start,end} of [...Object.values(functions),...Object.values(entries)]) {
    declarationsOnly = declarationsOnly.slice(0, start) +
      declarationsOnly.slice(start, end).replace(/[^\n]/g, ' ') +
      declarationsOnly.slice(end);
  }
  const [variables, globalIncludes, defines, extraDeclarations, staticDeclarations, declarationOrder, conditions] =
    parseGlobalSection(declarationsOnly);
  const firstEntry=Math.min(code.length,...Object.values(entries).map(info=>info.start));
  const parsed = {
    leading_comment: leadingComment,
    variables,
    functions,
    entry_points: Object.keys(entries),
    global_section_raw: code.slice(0,firstEntry).trim(),
    global_declarations_raw: declarationsOnly,
    global_includes: globalIncludes,
    defines,
    extra_declarations: extraDeclarations,
    static_declarations: staticDeclarations,
    declaration_order: declarationOrder,
    ...(conditions.length ? {conditions} : {})
  };
  if (typeof window !== 'undefined' && (code.includes('INO2UBI_NATIVE_OUTPUTS_V1') || code.includes('INO2UBI_FULL_OUTPUT')))
    window.ino2ubiReverseProject?.restorePortableOutputs(parsed, code);
  if (typeof window !== 'undefined' && (code.includes('INO2UBI_GENERATION_V1') || code.includes('INO2UBI_GENERATION_REQUIRED')))
    window.ino2ubiReverseProject?.restorePortableGeneration(parsed, code);
  if (typeof window !== 'undefined' && (code.includes('INO2UBI_CONTAINER_V1') || code.includes('INO2UBI_CONTAINER_REQUIRED')))
    window.ino2ubiReverseProject?.restorePortableContainer(parsed, code);
  return parsed;
}

// Для GitHub Pages / standalone
if (typeof window !== 'undefined') {
  window.parseArduinoCode = parseArduinoCode;
  window.extractFunctionBody = extractFunctionBody;
}
