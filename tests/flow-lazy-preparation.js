const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const source = fs.readFileSync(path.join(__dirname, "../_flow/modules/flow-runtime-service.js"), "utf8");
const runtime = vm.runInNewContext(source, {});

class FakeFile {
	constructor(parent, child) { this.path = child === undefined ? String(parent) : `${parent}/${child}`; }
}

let runnerBuilds = 0;
let signalReads = 0, signalActive = false, boundaryCalls = 0;
const boundaries = [];
const blockDebugSignal = { get active() { signalReads++; return signalActive; } };
const env = {
	blockDebugSignal,
	beforeDebugBlock(ctx, node) {
		boundaryCalls++;
		boundaries.push(['before', node.id]);
		return { after(value) { boundaries.push(['after', node.id, value]); }, leave() { boundaries.push(['leave', node.id]); } };
	},
	destinationContract: vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../_flow/modules/destination-contract.js"), "utf8"), {}),
	nodeOutputPath: (node) => node.out || node.props && node.props.out,
	File: FakeFile,
	blockName: (node) => node && node.block || "",
	nodeProps: (node) => Object.assign({}, node && node.props || {}),
	nodePath: (node) => String(node && node.id || ""),
	normalizeTree: (value) => value,
	currentProjectName: () => "Sample",
	canonicalPath: (value) => value.path || String(value),
	engineDir: () => "/engine",
	projectDir: () => "/project",
	effectiveConfig: () => ({}),
	intOption: (value, fallback) => value === undefined ? fallback : value,
	readScopePath: () => undefined,
	readObjectPath: () => undefined,
	writeScopePath: () => undefined,
	compileWriteScopePath: () => () => undefined,
	evaluateExpression: () => undefined,
	compileExpression: () => () => undefined,
	compileTemplateTree: (value) => () => value,
	literalValue: (value) => value,
	renderTemplate: (_template, ctx) => ctx,
	renderTemplateTree: (_ctx, value) => value,
	inputValue: () => undefined,
	safeFilePart: String,
	loadFlowLibrary: () => ({}),
	currentConvertigoContext: () => ({}),
	runtimeHandles: {
		assertSerializable: () => {}, closeAll: () => {}, isHandle: () => false,
		summary: (value) => value, create: () => {}, value: () => {}, close: () => {},
	},
};

const branch = (name) => ({
	__flowOrigin: "core",
	prepareNode() {
		runnerBuilds += 1;
		return (ctx, node) => {
			(ctx.scopes.local.executed || (ctx.scopes.local.executed = [])).push(node.id);
			return node.id;
		};
	},
	run: () => { throw new Error(`unprepared ${name} runner used`); },
});
const blocks = {
	if: {
		__flowOrigin: "core",
		prepareNode() {
			runnerBuilds += 1;
			return (ctx, node) => ctx.runNodes(ctx.scopes.input.takeThen ? node.then : node.else);
		},
		run: () => { throw new Error("unprepared if runner used"); },
	},
	then: branch("then"),
	else: branch("else"),
};

let index = 0;
function machineNode(node) {
	Object.defineProperty(node, "__flowMachineNodeIndex", {
		value: index++, enumerable: false, writable: false, configurable: false,
	});
	Object.freeze(node.props || {});
	for (const key of ["then", "else"]) {
		(node[key] || []).forEach(machineNode);
		Object.freeze(node[key] || []);
	}
	return Object.freeze(node);
}

const thenNode = { id: "then", block: "then", props: {} };
const elseNodes = Array.from({ length: 64 }, (_, item) => ({ id: `else-${item}`, block: "else", props: {} }));
const root = machineNode({ id: "branch", block: "if", props: {}, then: [thenNode], else: elseNodes });
const definition = Object.freeze({ nodes: Object.freeze([root]) });
const plan = runtime.prepareExecutionPlan({ definition, blocks, machineImage: true }, env);

assert.strictEqual(plan.preparedNodes.filter(Boolean).length, 0,
	"plan preparation should not build runners for branches that may never execute");
assert.strictEqual(runnerBuilds, 0);

const ctx = runtime.createRunContext({ input: { takeThen: true } }, definition, blocks, {}, plan, env);
ctx.scopes.local.executed = [];
ctx.trace = () => {};
runtime.executeNodes(ctx, definition.nodes, env);
assert.deepStrictEqual(ctx.scopes.local.executed, ["then"]);
assert.strictEqual(runnerBuilds, 2, "only the branch dispatcher and the selected child should be prepared");
assert.strictEqual(plan.preparedNodes.filter(Boolean).length, 2);

ctx.scopes.input.takeThen = true;
ctx.stopped = false;
runtime.executeNodes(ctx, definition.nodes, env);
assert.strictEqual(runnerBuilds, 2, "hot execution should reuse the selected branch runners");

ctx.scopes.input.takeThen = false;
ctx.stopped = false;
runtime.executeNodes(ctx, definition.nodes, env);
assert.strictEqual(runnerBuilds, 66, "the alternate branch should prepare only when first reached");
assert.strictEqual(plan.preparedNodes.filter(Boolean).length, 66);

console.log("flow lazy preparation tests passed");

// A normal request must neither construct instrumentation nor replace a warmed runner.
let debugCalls = 0;
env.providerDebugging = () => false;
env.debugPlan = env.debugBlock = () => { debugCalls++; throw new Error("ordinary instrumentation"); };
const runnerBefore = plan.preparedNodes[0].execute;
for (let run = 0; run < 100; run++) runtime.runFlowRequest({
 input: { takeThen: true }, includeTrace: false, learnSchema: false,
 __resolvedPlan: { plan, headHit: true }
}, null, env);
assert.strictEqual(debugCalls, 0);
assert.strictEqual(plan.preparedNodes[0].execute, runnerBefore);
assert.strictEqual(runnerBuilds, 66);
console.log("ordinary requests: zero debugger constructions/callbacks, same prepared runner over 100 runs");

// The cached ordinary runners observe the live indicator, including a request already executing.
assert.strictEqual(boundaryCalls, 0);
signalReads = 0;
ctx.stopped = false;
ctx.scopes.input.takeThen = true;
runtime.executeNodes(ctx, definition.nodes, env);
assert.strictEqual(signalReads, 2, "one indicator read per executed ordinary block");
assert.strictEqual(boundaryCalls, 0);
signalActive = true;
ctx.stopped = false;
runtime.executeNodes(ctx, definition.nodes, env);
assert.strictEqual(boundaryCalls, 2);
assert.deepStrictEqual(boundaries.map(item => item[0]), ['before','before','after','leave','after','leave']);
assert.strictEqual(plan.preparedNodes[0].execute, runnerBefore);
assert.strictEqual(runnerBuilds, 66);
signalActive = false;
console.log("live indicator: same ordinary prepared runners, one read per block detached, nested before/after while attached");

// Two parents can resolve the same child with an explicit catalog. Pause the first preparation
// inside its block and finish the other call before resuming it, as two worker threads can do.
{
	const snapshots = vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../_flow/modules/flow-execution-snapshot-service.js"), "utf8"), {});
	const cache = new Map();
	const shared = runtime.create({
		...env, sharedRuntime: true, flowSnapshotService: snapshots,
		sourceForFlowRequest: request => request.flowSource, parseSource: JSON.parse, sha256Hex: String,
		flowPlanCache: cache, readRuntimeBoundedCache: (plans, key) => plans.get(key),
		writeRuntimeBoundedCache: (plans, key, fingerprint, value) => plans.set(key, value).get(key),
	});
	const flowSource = JSON.stringify({ nodes: [{ block: "owner", props: {} }] });
	const run = owner => shared.runFlowRequest({ flowName: "Child", flowSource, input: { owner }, includeTrace: false }, catalog).result;
	let interrupted = false;
	const catalog = {
		owner: {
			__flowOrigin: "core",
			prepareNode() {
				if (!interrupted) {
					interrupted = true;
					assert.strictEqual(run("second"), "second");
				}
				return ctx => ctx.returnValue(ctx.scopes.input.owner);
			}
		}
	};
	assert.strictEqual(run("first"), "first");
	assert.strictEqual(run("warm"), "warm");
	assert.strictEqual(cache.size, 1);
	assert.ok(Object.isFrozen(cache.values().next().value));
}
