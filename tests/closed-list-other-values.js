var File=java.io.File, IO=Packages.org.apache.commons.io.FileUtils;
var __flowEngineDir=String(new File(arguments[0]).getCanonicalPath());
var __flowProjectDir=String(java.nio.file.Files.createTempDirectory('flow-closed-lists-').toFile());
var engine=eval(String(IO.readFileToString(new File(__flowEngineDir,'Engine.js'),'UTF-8')));
var failures=[],checks=0;
function assert(value,message){if(!value)throw Error(message);}
function scenario(name,run){checks++;try{run();}catch(e){failures.push(name+': '+(e.message||e));}}
function call(name,request){return JSON.parse(String(engine[name](JSON.stringify(request))));}
function text(value){return JSON.stringify(value).substring(0,600);}
function code(body){return 'const _flow = { sourceVersion: 3 }\nfunction Old({ input, config, result }) {\n'+body+'\n}\n';}
function definitions(source,type){
 var tree=call('describeTree',{target:'flow',name:'Old',flowSource:source}),found=null;
 assert(tree.ok!==false,'the Flow does not open: '+text(tree));
 (function visit(items){(items||[]).forEach(function(item){
  if(item.type===type)found=typeof item.info==='string'?JSON.parse(item.info):item.info;
  visit(item.children);
 });})(tree.children);
 assert(found,type+' is not in the tree');
 return found.propertyDefinitions;
}
var DYNAMIC='${input.any}';
function step(entry,value){return entry[0]+'({ '+(entry[3]?entry[3]+', ':'')+entry[1]+': '+(value===DYNAMIC?'`'+value+'`':JSON.stringify(value))+' })';}
function issues(source){return (call('flowSourceValidate',{code:source}).diagnostics||[]).filter(function(item){return item.code==='BLOCK_PROPERTY_ENUM_INVALID';});}
var CLOSED=[
 ['authoring.palette','position',['inside','before','after']],
 ['authoring.palette','detail',['normal','compact']],
 ['authoring.tree','detail',['compact','summary','inspect','full']],
 ['flow.tree','detail',['compact','summary','inspect','full']],
 ['block.code.get','target',['backend','frontend'],'name: "a.b"'],
 ['block.code.set','target',['backend','frontend'],'name: "a.b", code: "x"'],
 ['block.code.patch','target',['backend','frontend'],'name: "a.b"'],
 ['block.get','detail',['compact','summary','full'],'name: "a.b"'],
 ['block.list','detail',['summary','signature','compact','full']],
 ['block.list','origin',['core','project','reference']],
 ['block.code.rg','origin',['all','project','reference','core'],'pattern: "x"'],
 ['flow.apply','target',['flow','engine']],
 ['flow.context','mode',['read','write']],
 ['flow.outputSchema','source',['effective','declared','static','learned']],
 ['flow.context','detail',['normal','compact','summary']],
 ['flow.tree','target',['flow','engine']],
 ['config.mutate','op',['set','merge','remove'],'path: "a.b"'],
 ['config.mutate','persist',['draft','save','none'],'path: "a.b"'],
 ['schema.adopt','persist',['draft','save','none'],'qname: "A"']
];
// A property which takes a value of any type keeps its own editor, which proposes the same list.
function closed(shown){return !shown.freeText && shown.editorMode===(shown.kind==='value'?'custom':'choice');}
CLOSED.forEach(function(entry){
 var name=entry[0]+'.'+entry[1];
 scenario(name+' is a closed list',function(){
  var shown=definitions(code('  local.t = '+step(entry,entry[2][0])),entry[0])[entry[1]];
  assert(JSON.stringify(shown['enum'])===JSON.stringify([''].concat(entry[2])) && closed(shown),text(shown));
  [''].concat(entry[2],DYNAMIC).forEach(function(value){
   var found=issues(code('  local.t = '+step(entry,value)));
   assert(!found.length,'a shown choice is told as wrong: '+text(found));
  });
 });
 scenario(name+' keeps a value written before the list',function(){
  var source=code('  local.t = '+step(entry,'former')+'\n  result.a = 1');
  var shown=definitions(source,entry[0])[entry[1]];
  assert(shown['enum'].indexOf('former')===entry[2].length+1 && closed(shown),'the value is not shown: '+text(shown));
  var found=issues(source);
  assert(found.length===1 && found[0].severity==='warning' && /former/.test(found[0].message) && /kept/.test(found[0].message) && !/allowed values/.test(found[0].message),'the value is not told: '+text(found));
  var other=call('applyMutation',{target:'flow',name:'Old',flowSource:source,mutation:{op:'replace',path:'nodes[1].props.value',value:2}});
  assert(other.ok!==false && /former/.test(text(other.flowSource||other.source||other)),'a change elsewhere is refused or loses it: '+text(other));
  var chosen=call('applyMutation',{target:'flow',name:'Old',flowSource:source,mutation:{op:'replace',path:'nodes[0].props.'+entry[1],value:entry[2][1]}});
  assert(chosen.ok!==false && !/former/.test(text(chosen.flowSource||chosen.source)),'the value cannot be replaced by a choice: '+text(chosen));
 });
});
scenario('a Flow which holds a value written before the list is saved, read again and run',function(){
 var source=code('  if (input.never) {\n    local.t = flow.tree({ name: "Old", detail: "former" })\n  }\n  result.a = 1');
 var set=call('flowCodeSet',{name:'Old',code:source});
 assert(set.ok && /former/.test(JSON.stringify(set.warnings||set.diagnostics||[])),'save: '+text(set));
 assert(/detail: "former"/.test(call('flowCodeGet',{name:'Old'}).code),'the saved text lost it');
 var run=call('flowCodeRun',{name:'Old',code:source,includeTrace:false});
 assert(run.ok && /"a":1/.test(JSON.stringify(run)),'run: '+text(run));
});
scenario('a list without this rule still refuses another value',function(){
 IO.writeStringToFile(new File(__flowProjectDir,'_flow/blocks/probe/policy.block.js'),
  'const _meta={sourceVersion:2,properties:{onError:{kind:"template",type:"string",enum:["throw","return"]}},runtime:"rhino"};\n(function(){return {run:function(){return {};}};}())','UTF-8');
 assert(!call('flowCodeSet',{name:'Policy',code:code('  probe.policy({ onError: "raise" })')}).ok,'accepted');
});
scenario('no value for the detail of authoring.tree gives the compact tree, as when it is not set',function(){
 function size(detail){
  var run=call('flowCodeRun',{name:'Tree',code:'const _flow = { sourceVersion: 3 }\nfunction Tree({ input, config, result }) {\n  local.t = authoring.tree({ surface: "virtual"'+detail+' })\n  result.size = JSON.stringify(local.t).length\n}\n',includeTrace:false});
  assert(run.ok,'run: '+text(run));
  return Number((/"size":(\d+)/.exec(JSON.stringify(run))||[])[1]);
 }
 var unset=size(''),none=size(', detail: ""');
 assert(unset>0 && none===unset,'not set: '+unset+', no value: '+none);
});
[['authoring.action','actionId',['generate','build','openBuilt','dev.start','dev.stop','dev.open','dev.sync']],
 ['ldap.authenticate','loginAttribute',['uid','mail','sAMAccountName','userPrincipalName']]].forEach(function(entry){
 scenario(entry[0]+'.'+entry[1]+' proposes values and takes any other',function(){
  var source=code('  local.t = '+step(entry,'own-value')),shown=definitions(source,entry[0])[entry[1]];
  assert(JSON.stringify(shown['enum'])===JSON.stringify(entry[2]) && shown.freeText===true,text(shown));
  assert(!issues(source).length,'another value is told as wrong');
 });
});
if(failures.length)throw Error(failures.length+' of '+checks+'\n'+failures.join('\n'));
print('closed-list-other-values OK ('+checks+' checks)');
