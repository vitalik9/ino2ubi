'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {root,loadProduction,exportBlock}=require('./lib/load');
const {main}=require('./professional-container-reconstruction-regression');
const baseline=require('../examples/stage33.1.4/comparison.json');
const destination=path.join(root,'examples/stage33.1.5.1');
const leaves=nodes=>nodes.flatMap(node=>node.blocks?leaves(node.blocks):[node]);
const plain=value=>JSON.parse(JSON.stringify(value));
const render=fragments=>fragments.map(f=>f.tokens.map(t=>t.text??'<'+t.tag.kind+':'+(t.tag.targetName??'')+'>').join('')).join('\n');

function verifyRoundtrip({win,label,entry,round}) {
  if(label!=='LCD') return;
  const info=entry.state.variables.Char_Bits;
  assert.equal(info.nativeLiteralString,true);
  const b=round.blocks[0],setup=render(b.code.fragments.filter(f=>f.hostSection==='setup'));
  assert.match(setup,/ITJ_parseChar_?<instance-uuid:>\(\s*<parameter:Char_Bits>/);
  assert.doesNotMatch(setup,/__ino2ubi_string_|\.c_str\(/);
  assert.equal(b.parameters.find(p=>p.name==='Char_Bits').isInsertWithoutBrackets,false);
  const reverse=win.ino2ubiReverseProject;
  const imported=reverse.project(round,reverse.choices(round)[0],{filename:'LCD.ubi'});
  const ws=imported.workspace||leaves(imported.package.blocks)[0].workspace;
  assert.deepEqual(Array.from(reverse.reconstructionIssues(ws.source)),[]);
  const changed=plain(entry.state); delete changed.variables.Char_Bits.nativeLiteralString;
  assert.throws(()=>win.ino2ubiProfessional.build({template:win.ino2ubiProfessionalTemplate,name:entry.name,
    state:changed,source:entry.source,allowMultipleInstances:true}),/строковая подстановка/);
}

function verifySample({win,label,model,nodes,save}) {
  const reverse=win.ino2ubiReverseProject;
  if(label==='LCD') {
    const node=nodes[0],preview=cfg=>reverse.generationPreview(model,node.id,node.workspace,cfg,'ESP32',true,true,true,true,true,true);
    const info=preview({}),reload=info.parameters.find(p=>p.symbol==='Use_Reload'),bits=info.parameters.find(p=>p.symbol==='Char_Bits');
    assert.ok(reload&&bits);
    for(const value of [false,true]){
      const result=preview({[reload.key]:value});
      assert.equal(result.diagnostics.length,0);
      assert.match(result.source,/ITJ_parseChar\(\s*"00000,01010/);
      assert.doesNotMatch(result.source,/String Char_Bits/);
      save('LCD-'+value+'.preview.ino',result.source);
    }
    const changed=preview({[bits.key]:'00001,00000,00000,00000,00000,00000,00000,00000'});
    assert.match(changed.source,/ITJ_parseChar\(\s*"00001,00000/);
  }
  if(label==='FLProgHA') {
    for(const name of ['SwitchHA','ButtonHA']){
      const node=nodes.find(n=>n.name===name),block=model.blocks.find(b=>b.key===node.id);
      const baseline=reverse.generationPreview(model,node.id,node.workspace,{},'ESP32',true,true,true,true,true,true);
      assert.equal(baseline.diagnostics.length,0,baseline.diagnostics.join('\n'));
      assert.match(baseline.source,new RegExp('void on'+(name==='SwitchHA'?'Switch':'Button')+'Command\\('));
      save('FLProgHA-'+name+'.preview.ino',baseline.source);
      const broken=plain(model);
      const target=broken.blocks.find(b=>b.key===block.key);
      const callback=target.code.fragments.find(f=>f.hostSection==='function');
      const base=name==='SwitchHA'?'_swVal_':'_btnPtr_';
      const index=callback.tokens.findIndex(t=>t.text?.endsWith(base));
      assert.ok(index>=0&&callback.tokens[index+1].tag);
      const setup=target.code.fragments.find(f=>f.hostSection==='setup');
      setup.tokens.push({kind:'text',text:'\n(void)'+base},callback.tokens[index+1],{kind:'text',text:';\n'});
      const checked=reverse.generationPreview(broken,node.id,node.workspace,{},'ESP32',true,true,true,true,true,true);
      assert.ok(checked.diagnostics.some(d=>d.includes('нет подтверждённого объявления UUID')&&d.includes(base.slice(0,-1))),
        checked.diagnostics.join('\n'));
      assert.ok(checked.unresolved.includes(setup.key));
    }
  }
}

function literalProbe() {
  const win=loadProduction();
  try{
    const builder=win.ino2ubiProfessional,reader=win.ino2ubiReverseParser,reverse=win.ino2ubiReverseProject;
    const template=win.ino2ubiProfessionalTemplate;
    const text=t=>({text:t}),tag={kind:'parameter',name:'Text'};
    const part=(name,section,position,nativeTokens)=>({name,nativeName:name,scope:'instance',section,position,nativePosition:position,
      conditionType:'none',source:'',nativeTokens});
    const built=builder.build({template,name:'Native string literal',source:'',allowMultipleInstances:false,nativeContainerLayout:true,
      state:{variables:{Text:{role:'parameter',type:'String',alias:'Text',default:'"abc"',species:'input',isInsertWithoutBrackets:false}}},
      codeParts:[part('Helper','declare','stop',[text('const char* identity(const char* p) { return p; }\n')]),
        part('Uses','loop','insert',[text('const char* value = identity('),tag,text(');\nString copy('),tag,
          text(');\nSerial.print(value);\nSerial.print(copy);\nSerial.print(F('),tag,text('));\nSerial.print("literal");\n')])]});
    const m=reader.parse(builder.utf16le(built.xml));
    const p=reverse.project(m,reverse.choices(m)[0],{filename:'literal.ubi'});
    const ws=p.workspace||leaves(p.package.blocks)[0].workspace;
    const state=win.parseArduinoCode(ws.source);
    assert.equal(state.variables.Text.nativeLiteralString,true);
    assert.deepEqual(Array.from(reverse.reconstructionIssues(ws.source)),[]);
    assert.match(ws.source,/F\(Text\)/);
    const result=exportBlock(win,ws.source,{state,allowMultiple:false,core:'2.0.17'});
    assert.equal(result.errors.length,0,result.errors.join('\n'));
    const round=reader.parse(builder.utf16le(result.xml));
    const code=render(round.blocks[0].code.fragments);
    assert.match(code,/identity_?<instance-uuid:>\(<parameter:Text>\)/);
    assert.match(code,/String copy\(<parameter:Text>\)/);
    assert.match(code,/F\(<parameter:Text>\)/);
    assert.match(code,/Serial.print\("literal"\)/);
    assert.doesNotMatch(code,/__ino2ubi_string_|\.c_str\(/);
    const edited=plain(state);edited.variables.Text.default='"changed"';
    const editedResult=exportBlock(win,ws.source,{state:edited,allowMultiple:false,core:'2.0.17'});
    assert.equal(editedResult.errors.length,0);
    const editModel=reader.parse(builder.utf16le(editedResult.xml));
    assert.equal(editModel.blocks[0].parameters.find(x=>x.name==='Text').form.defaultValue,'changed');
    assert.match(render(editModel.blocks[0].code.fragments),/F\(<parameter:Text>\)/);
    const invalid=ws.source.replace('Serial.print(value);','Serial.print(Text.length());');
    assert.throws(()=>exportBlock(win,invalid,{allowMultiple:false,core:'2.0.17'}),/неизменяемый литерал/);
    const ordinary='String Text="abc"; // par\nvoid setup(){}\nvoid loop(){Serial.print(Text.length()); Serial.print(Text.c_str()); Serial.print(F("literal"));}';
    const direct=exportBlock(win,ordinary,{allowMultiple:false,core:'2.0.17'});
    assert.equal(direct.errors.length,0,direct.errors.join('\n'));
    const directCode=render(reader.parse(builder.utf16le(direct.xml)).blocks[0].code.fragments);
    assert.match(directCode,/String __ino2ubi_string_Text = <parameter:Text>/);
    assert.match(directCode,/__ino2ubi_string_Text\.length\(\)/);
    assert.match(directCode,/__ino2ubi_string_Text\.c_str\(\)/);
    assert.match(directCode,/F\("literal"\)/);
    if(process.argv.includes('--fixtures')){
      fs.mkdirSync(destination,{recursive:true});
      fs.writeFileSync(path.join(destination,'literal-probe.ino'),ws.source);
      fs.writeFileSync(path.join(destination,'literal-probe.ubi'),Buffer.from(builder.utf16le(result.xml)));
    }
    console.log('PASS native literal, const char*, explicit String, F(), edited default, ordinary String semantics and literal lifetime');
  }finally{win.close();}
}

literalProbe();
main({baseline,output:destination,requireComplete:true,verifyRoundtrip,verifySample,additionalUI:true})
  .catch(error=>{console.error(error);process.exitCode=1;});
