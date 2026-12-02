// A block call on the right of && or || in a condition stays refused (FLOWSCRIPT_V3_CALL_RESULT, decision of 02/12), and
// the refusal gives the exact rewrite: the source written as it proposes is read, and runs as the original source runs in
// Node, including when the left side keeps JavaScript from calling the block (an invalid text it would fail to parse).
var engineDir = new java.io.File(arguments.length ? arguments[0] : "_flow").getCanonicalFile();
var __flowEngineDir = String(engineDir.getAbsolutePath());
var __flowProjectDir = String(java.nio.file.Files.createTempDirectory("flow-v3-call-in-condition-").toFile().getAbsolutePath());
var files = Packages.org.apache.commons.io.FileUtils;
var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
var Reader = Packages.com.convertigo.libflowengine.FlowScriptV3Reader;
function api(name, request) { return JSON.parse(String(engine[name](JSON.stringify(request)))); }
function check(ok, message) { if (!ok) throw new Error(message); }
function program(lines) { return 'const _flow = { sourceVersion: 3 }\nfunction Example({ input, config, result }) {\n' + lines.join('\n') + '\n}'; }
function node(code, input) {
	var script = 'const json = { parse: ({ text }) => JSON.parse(text) };\n' + code.replace(/^const _flow = [^\n]*\n/, '') +
		'\nconst args = { input: JSON.parse(process.argv[1]), config: {}, result: {} };\nconst value = Example(args);\n' +
		'process.stdout.write(JSON.stringify(value === undefined ? args.result : value));';
	var command = new java.util.ArrayList();
	['node', '-e', script, JSON.stringify(input)].forEach(function (part) { command.add(new java.lang.String(String(part))); });
	var process = new java.lang.ProcessBuilder(command).redirectErrorStream(true).start();
	var reader = new java.io.BufferedReader(new java.io.InputStreamReader(process.getInputStream(), 'UTF-8'));
	var output = '', part;
	while ((part = reader.readLine()) !== null) output += String(part);
	check(process.waitFor() === 0, 'Node: ' + output + '\n' + script);
	return output;
}
// The source written as the hint says: the lifted statements before the if, and the condition it gives.
function rewrite(lines, line, hint) {
	var lifted = /keep that order with an if before this one, (.*), then write if \((.*)\) \{ … \}\.$/.exec(hint);
	check(lifted, 'hint without an exact rewrite: ' + hint);
	var index = line - 3, original = lines[index], indent = /^\s*/.exec(original)[0];
	var head = original.substring(0, original.indexOf('if (')) + 'if (' + lifted[2] + ') {';
	return lines.slice(0, index).concat([indent + lifted[1], head], lines.slice(index + 1));
}
function exact(label, lines, line, inputs) {
	var refused = JSON.parse(String(Reader.read(program(lines), null))).diagnostics[0] || {};
	check(refused.code === 'FLOWSCRIPT_V3_CALL_RESULT' && refused.line === line, label + ': ' + JSON.stringify(refused));
	var written = program(rewrite(lines, line, String(refused.hint)));
	var read = JSON.parse(String(Reader.read(written, null)));
	check(!read.diagnostics.length, label + ' rewrite refused: ' + JSON.stringify(read.diagnostics) + '\n' + written);
	inputs.forEach(function (input) {
		var run = api('flowCodeRun', { name: 'Example', code: written, input: input, includeTrace: false });
		check(run.ok, label + ' run ' + JSON.stringify(input) + ': ' + JSON.stringify(run).substring(0, 1200) + '\n' + written);
		var flow = JSON.stringify(run.result), javascript = node(program(lines), input);
		check(flow === javascript, label + ' ' + JSON.stringify(input) + ': Flow ' + flow + ' but JavaScript ' + javascript + '\n' + written);
	});
}
exact('call on the right of &&', [
	'  if (input.ok && json.parse({ text: input.data }).n > 1) {',
	'    return { big: true }',
	'  }',
	'  return { big: false }'
], 3, [{ ok: false, data: 'not json' }, { ok: true, data: '{"n":2}' }, { ok: true, data: '{"n":0}' }]);
exact('call on the right of ||', [
	'  if (!input.ok || !json.parse({ text: input.data }).valid) {',
	'    return { refused: true }',
	'  }',
	'  return { refused: false }'
], 3, [{ ok: false, data: 'not json' }, { ok: true, data: '{"valid":true}' }, { ok: true, data: '{"valid":false}' }]);
exact('call inside a longer condition', [
	'  const limit = 3',
	'  if (input.ok && json.parse({ text: input.data }).n > limit && input.strict) {',
	'    return { over: true }',
	'  }',
	'  return { over: false }'
], 4, [{ ok: false, data: 'x', strict: true }, { ok: true, data: '{"n":5}', strict: true }, { ok: true, data: '{"n":5}', strict: false }]);
print('flowscript-v3-call-in-condition: ok');
