// @convertigo-runtime: stateless-v1
(function () {
	var globalScope = this;
	// Bootstrap-owned flag: this realm is discarded after the selected request.
	var privateDebug = typeof __providerPrivateDebug !== "undefined" && __providerPrivateDebug === true;
	var sharedRuntime = privateDebug || typeof __flowRuntimeApi === "undefined" ? null : __flowRuntimeApi;
	// runtime configurations of the revision, by project, Flow and named configurations, valid for a symbols generation
	var localImplicitNames = Object.create(null);
	var runtimeConfigs = sharedRuntime && typeof sharedRuntime.symbolsGeneration === "function" ? sharedRuntime.newCache(512) : null;
	var File = Packages.java.io.File;
	var Arrays = Packages.java.util.Arrays;
	var JavaBoolean = Packages.java.lang.Boolean;
	var JavaNumber = Packages.java.lang.Number;
	var JavaString = Packages.java.lang.String;
	var JavaObject = Packages.java.lang.Object;
	var NativeJavaObject = Packages.org.mozilla.javascript.NativeJavaObject;
	var JsonData = Packages.com.twinsoft.convertigo.engine.util.JsonData;
	if (typeof JsonData.containsNoHandles !== "function") JsonData = null;
	var ObjectMapper = Packages.com.fasterxml.jackson.databind.ObjectMapper;
	var YAMLFactory = Packages.com.fasterxml.jackson.dataformat.yaml.YAMLFactory;
	var FileUtils = Packages.org.apache.commons.io.FileUtils;
	var ResourceFiles = Packages.java.nio.file.Files;
	var ResourceCopyOption = Packages.java.nio.file.StandardCopyOption;
	var Base64 = Packages.java.util.Base64;
	var JavaSystem = Packages.java.lang.System;
	var ConcurrentHashMap = Packages.java.util.concurrent.ConcurrentHashMap;
	var ReentrantLock = Packages.java.util.concurrent.locks.ReentrantLock;
	var FlowEngineBridge = Packages.com.twinsoft.convertigo.engine.flow.FlowEngineBridge;
	// The Java packages of the engine. This code is evaluated once for a runtime, before any call: during a call,
	// Packages (and java, javax, org, com, edu, net) are those of the class path of the project of the call, a new object
	// at each call in the shared runtime of the server, which looks up again every name it is asked for.
	var enginePackages = Packages;
	var engineClasses = new ConcurrentHashMap();
	/**
	 * @return a class of the JDK or of the engine, looked up once for the runtime, with the class path of the engine
	 *         (the libraries of a project never hide it), and by its full name: Packages.a.b.C also looks up "a.b" as a
	 *         class (and "a" when not known yet), each lookup taking the class loading lock of its name in the class
	 *         loader of the project of the call. A Java package, as Packages gives it, when there is no such class. The
	 *         scripts evaluated by the engine (blocks, libraries, modules) reach it as flowEngineClass; a class of a
	 *         project is projectClass.
	 */
	function engineClass(name) {
		name = String(name);
		var known = engineClasses.get(name);
		if (known === null) {
			// in a JavaScript holder: a Java map gives back the Java class of a Rhino class, not the Rhino class
			engineClasses.putIfAbsent(name, Object.freeze({ value: enginePackages[name] }));
			known = engineClasses.get(name);
		}
		return known.value;
	}
	var RhinoContext = engineClass("org.mozilla.javascript.Context");
	var NativeJavaClass = engineClass("org.mozilla.javascript.NativeJavaClass");
	var JavaHashMap = engineClass("java.util.HashMap");
	var MessageDigest = engineClass("java.security.MessageDigest");
	var EngineClass = engineClass("com.twinsoft.convertigo.engine.Engine");
	var TagManager = engineClass("com.twinsoft.convertigo.engine.tags.TagManager");
	var UndefinedSymbolsException = engineClass("com.twinsoft.convertigo.engine.UndefinedSymbolsException");
	var JsonValues = engineClass("com.twinsoft.convertigo.engine.util.JsonValues");
	var RowCursor = engineClass("com.twinsoft.convertigo.engine.flow.rows.RowCursor");
	var RowStreamException = engineClass("com.twinsoft.convertigo.engine.flow.rows.RowStreamException");
	var EmitSpool = engineClass("com.twinsoft.convertigo.engine.flow.rows.EmitSpool");
	var sharedModuleBridge = false;
	try { sharedModuleBridge = typeof FlowEngineBridge.evalSharedModule === "function"; } catch (olderEngine) { }
	// an engine keeping the compiled code of files on disk across restarts (FlowEngineBridge.compileScript)
	var bytecodeCacheBridge = false;
	try { bytecodeCacheBridge = typeof FlowEngineBridge.compileScript === "function"; } catch (olderEngine) { }
	// an engine keeping what is computed from the content of sources for all its runtimes (FlowEngineBridge.sharedSourceMemo)
	var sourceMemoBridge = false;
	try { sourceMemoBridge = typeof FlowEngineBridge.sharedSourceMemo === "function"; } catch (olderEngine) { }

	var JavascriptDebugger = engineClass("com.twinsoft.convertigo.engine.debug.JavascriptDebugger");
	// NativeJavaClass throws on an absent member, even under typeof. Probe once at bootstrap.
	var providerDebuggerBridge = false, blockDebugSignal = null;
	try { providerDebuggerBridge = typeof JavascriptDebugger.providerDebugging === "function"; } catch (olderDebugger) { }
	try {
		if (typeof JavascriptDebugger.participantSelected === "function") blockDebugSignal = JavascriptDebugger.signal;
	} catch (olderParticipantTransport) { }
	function providerDebugging() { return providerDebuggerBridge && JavascriptDebugger.providerDebugging(); }
	function beforeDebugBlock(ctx, node) {
		if (!JavascriptDebugger.participantSelected()) return null;
		var participant = ctx.blockDebugParticipant;
		if (participant === undefined) {
			participant = debugPlan({ definition: ctx.definition, blocks: ctx.blocks }, ctx.request);
			ctx.blockDebugParticipant = participant || null;
		}
		return participant ? participant.enter(ctx, node) : null;
	}

	function debugSourceUrl(file) {
		var root = projectDir();
		var relative = root ? resourceRelativePath(root.getCanonicalFile(), file.getCanonicalFile()) : "";
		if (relative) return projectNameForRoot(root) + "/" + relative;
		// External library sources retain their owning project's identity.
		var path = canonicalPath(file), parent = file.getParentFile();
		while (parent && !new File(parent, "c8oProject.yaml").isFile()) parent = parent.getParentFile();
		return parent ? projectNameForRoot(parent) + "/" + path.substring(canonicalPath(parent).length + 1) : path;
	}


	function debugSourceInfo(request, blocks, description) {
		if (!blockDebugSignal) return null;
		var name = String(request.flowName || request.name || String(request.flowQName || '').split('.').pop());
		// Unnamed drafts have no persistent file target in this prototype.
		if (!name || !projectDir()) return null;
		var file = projectFlowCodeFile(name);
		var source = isFlowScriptSource(request.flowSource) ? String(request.flowSource) : file.isFile() ? readSourceFile(file) : '';
		if (!source) return null;
		var uri=debugSourceUrl(file), revision=sha256Hex(source);
		var ids=loadEngineModule('debug-source-identities.js');
		// Capture source lines before sourceFromFlowScript strips parser bookkeeping.
		var original=ids.create(parseFlowScript(blocks || loadBlocks(),source,{allowMissingBlocks:description}),uri,revision), lines={};
		original.entries.forEach(function(entry){lines[entry.pointer]=entry.line;});
		return {uri:uri,revision:revision,source:source,lines:lines};
	}
	function debugPlan(plan, request) {
		var info=debugSourceInfo(request,plan.blocks);
		if (!info) return null;
		var table=loadEngineModule('debug-source-identities.js').create(plan.definition,info.uri,info.revision,info.lines);
		return loadEngineModule('flow-debugger-participant.js').create(function(kind,inspect){return JavascriptDebugger.participant(kind,inspect);},table,info.source,function(value){return String(JavascriptDebugger.preview(value));});
	}
	function debugBlock(block) {
		if (!block || !block.__graphRhino) return block;
		var rhino = block.__graphRhino;
		var file = rhino.file;
		var url = debugSourceUrl(file);
		var source = readSourceFile(file);
		if (rhino.inline) source = String(extractFlowScriptBlockMeta(source).code);
		var adapter = Object.create(block);
		// Source-level debugging must keep the private Rhino call boundary, never a shared contract.
		Object.defineProperty(adapter, "debugContract", { value: null });
		function state(ctx) {
			var instances = ctx.debugImplementationInstances || (ctx.debugImplementationInstances = new Map());
			var value = instances.get(block);
			if (!value) {
				var scope = compiledScriptScope(RhinoContext.getCurrentContext());
				value = { scope: scope, implementation: JavascriptDebugger.compileProviderImplementation(source, url, scope), runners: new Map() };
				instances.set(block, value);
			}
			return value;
		}
		function call(value, fn, self, args) { return JavascriptDebugger.callProviderFunction(fn, self, args, value.scope); }
		Object.defineProperty(adapter, "run", { value: function (ctx, node) {
			var value = state(ctx);
			return call(value, value.implementation[rhino.entry], value.implementation, [ctx, node]);
		} });
		Object.defineProperty(adapter, "prepareNode", { value: function (node, helpers) {
			return function (ctx) {
				var value = state(ctx), implementation = value.implementation;
				if (!value.runners.has(node)) {
					value.runners.set(node, typeof implementation.prepareNode === "function"
						? call(value, implementation.prepareNode, implementation, [node, helpers]) : null);
				}
				var runner = value.runners.get(node);
				return runner ? call(value, runner, null, [ctx, node]) : call(value, implementation[rhino.entry], implementation, [ctx, node]);
			};
		} });
		return adapter;
	}

	var yamlMapper = new ObjectMapper(new YAMLFactory());
	var jsonMapper = new ObjectMapper();
	var scopeNames = ["request", "input", "config", "local", "result", "trace", "current", "parent", "chunk", "acc", "value"];



	var localExecutionState = {};
	function executionState() {
		var state = sharedRuntime ? __flowExecutionState : localExecutionState;
		if (!state.virtualDefinitionRefs) {
			state.virtualDefinitionRefs = {}; state.virtualDefinitionEntries = {}; state.virtualDefinitionCount = 0;
			state.generatedSchemaCapture = null;
			state.generatedSchemaStats = { hits: 0, misses: 0, writes: 0, bypasses: 0 };
		}
		return state;
	}
	function initializeExecutionState() {
		var state = executionState();
		if (!state.rowPlans) { state.rowPlans = new WeakMap(); state.rowResults = new WeakMap(); }
		return state;
	}

	var compiledScriptCache = {};
	var compiledScriptCacheSizeValue = 0;
	var compiledScriptCacheClock = 0;
	var compiledScriptCacheLimit = 1024;
	var delegatedModuleEvaluations = 0;
	var compiledScriptStats = {
		hits: 0,
		misses: 0,
		evictions: 0
	};
	var cacheUtilsModule = null;
	var fingerprintUtilsModule = null;
	var flowNodeUtilsModule = null;
	var sourceLayoutModule = null;
	var currentSourcePaths = null;
	var expressionUtilsModule = null;
	var runtimeHandleUtilsModule = null;
	var iconServiceModule = null;
	var flowRuntimeServiceModule = null;
	var runPlanHeadServiceModule = null;
	var frontendProviderServiceModule = null;
	var flowRuntimeServiceEnvInstance = null;
	var runPlanHeadEnvInstance = null;
	var graphBlockRuntimeEnvInstance = null;
	// One frontbuilder companion (document server) per provider for the whole
	// Convertigo server, shared by every Rhino scope that evaluates this engine. The
	// handle lives in the generic Convertigo shared server map as plain Java objects
	// (process, streams, lock, sequence): no Rhino object crosses scopes or threads.
	var SHARED_DOCUMENT_SERVERS_KEY = "flow.frontbuilder.documentServers";
	var localDocumentServerRegistry = new Packages.java.util.concurrent.ConcurrentHashMap();

	// A Java ConcurrentHashMap published once under key in the generic Convertigo
	// shared server map (created synchronized on that map, so two scopes cannot publish
	// competing instances). Standalone engines (tests) get the local fallback.
	function sharedServerJavaMap(key, fallback, initialize) {
		var shared = null;
		try {
			var app = Packages.com.twinsoft.convertigo.engine.Engine.theApp;
			shared = app ? app.getShareServerMap() : null;
		} catch (ignoredStandalone) {
			shared = null;
		}
		if (!shared) {
			return fallback;
		}
		var map = shared.get(key);
		if (map == null) {
			map = new Packages.org.mozilla.javascript.Synchronizer(function () {
				var current = shared.get(key);
				if (current == null) {
					current = new Packages.java.util.concurrent.ConcurrentHashMap();
					if (initialize) initialize(current);
					shared.set(key, current);
				}
				return current;
			}, shared)();
		}
		return map;
	}

	function sharedDocumentServerRegistry() {
		return sharedServerJavaMap(SHARED_DOCUMENT_SERVERS_KEY, localDocumentServerRegistry, function (registry) {
			registry.put("__startLock", new Packages.java.util.concurrent.locks.ReentrantLock());
		});
	}

	function sharedDocumentServerStartLock(registry) {
		var lock = registry.get("__startLock");
		if (lock == null) {
			registry.putIfAbsent("__startLock", new Packages.java.util.concurrent.locks.ReentrantLock());
			lock = registry.get("__startLock");
		}
		return lock;
	}

	// Locks shared by every Rhino scope evaluating this engine, as plain Java objects in the shared server map: the
	// Convertigo bridge runs a production build on another runtime than the authoring one (engine 8.5 and later), and
	// a background rebuild runs on its own thread
	var SHARED_LOCKS_KEY = "flow.frontbuilder.locks";
	var localSharedLocks = new ConcurrentHashMap();

	function sharedLock(name) {
		var locks = sharedServerJavaMap(SHARED_LOCKS_KEY, localSharedLocks);
		var lock = locks.get(name);
		if (lock == null) {
			locks.putIfAbsent(name, new ReentrantLock());
			lock = locks.get(name);
		}
		return lock;
	}

	// The packages of the builders are installed one at a time on the server
	function frontendBuilderDependencyLock() {
		return sharedLock("builderDependencies");
	}

	// The actions writing the generated application of a project (install, generate, check, build) run one at a time
	// for that project on the server, whichever runtime or thread runs them
	function frontendProjectActionLock(request) {
		var root = frontendProjectRootFile(request || {});
		return sharedLock("frontendActions:" + (root ? canonicalPath(root) : String(request && request.projectDir || "")));
	}

	// Production builds one at a time on the server, whichever runtime or thread runs them, to bound the peak memory
	var frontendProductionBuildLock = sharedLock("productionBuilds");

	function frontendDocumentServerCount() {
		var count = 0;
		var entries = sharedDocumentServerRegistry().entrySet().iterator();
		while (entries.hasNext()) {
			var entry = entries.next();
			if (String(entry.getKey()) !== "__startLock" && entry.getValue().get("process").isAlive()) count++;
		}
		return count;
	}

	function documentServerView(entry, selection) {
		return {
			entry: entry,
			process: entry.get("process"),
			writer: entry.get("writer"),
			reader: entry.get("reader"),
			lock: entry.get("lock"),
			sequence: entry.get("sequence"),
			providerKey: String(entry.get("providerKey")),
			providerSelection: selection
		};
	}
	// Catalog construction is single-flight only on a cold generation. Hot reads never take these locks.
	var blockCatalogBuildLocks = new ConcurrentHashMap();
	var runtimeState = {
		id: String(new Date().getTime()) + "-" + Math.floor(Math.random() * 1000000),
		startedAt: new Date().toISOString(),
		frontendDevServers: {},
		frontendDevAddresses: {},
		frontendProductionBuilds: {},
		frontendDocumentServerStats: {
			starts: 0,
			reuses: 0,
			fallbacks: 0,
			errors: 0,
			lastError: ""
		},
		frontendProviders: {
			cache: {},
			rejected: {},
			stats: {}
		},
		blockArtifactCompilerFingerprint: null,
		flowPlanCompilerFingerprint: null,
		sourceMemoFingerprint: null,
		// by kind: calls, builds (misses) and bypasses (working copies, or a catalog of no known revision)
		sourceMemoStats: {},
		flowSnapshotStats: {
			compiles: 0,
			hydrations: 0,
			sourceMs: 0,
			parseMs: 0,
			createMs: 0,
			hydrateMs: 0,
			payloadBytes: 0,
			maxPayloadBytes: 0
		},
		persistentFrontendDocuments: {
			hits: 0,
			misses: 0,
			writes: 0,
			errors: 0,
			pruned: false
		},
		frontendDependencyFingerprints: {},
		caches: {
			blocks: createRuntimeMapCacheState(),
			coreBlocks: createRuntimeMapCacheState(),
			blockArtifacts: createRuntimeMapCacheState(),
			blockCatalogHeads: createRuntimeMapCacheState(),
			types: createRuntimeMapCacheState(),
			flowPlans: createRuntimeBoundedMapCacheState(256),
			runPlanHeads: createRuntimeBoundedMapCacheState(256),
			configDefinitions: createRuntimeMapCacheState(),
			libraries: createRuntimeMapCacheState(),
			engineModules: createRuntimeMapCacheState(),
			propertyEditor: createRuntimeCacheState(),
			treeSnapshots: createRuntimeBoundedMapCacheState(8),
			frontendDocuments: createRuntimeBoundedMapCacheState(128),
			frontendBindingContexts: createRuntimeBoundedMapCacheState(64),
			frontendBindingCandidates: createRuntimeBoundedMapCacheState(512),
			expressionTokens: createRuntimeBoundedMapCacheState(4096),
			expressionPrograms: createRuntimeBoundedMapCacheState(4096),
			// the source memo of this runtime, for an engine that does not keep it for all its runtimes
			sourceMemo: createRuntimeBoundedMapCacheState(2048),
			// the checks of FlowScript working copies, by revision (flowCodeValidationMemo)
			flowCodeValidations: createRuntimeBoundedMapCacheState(64)
		}
	};

	function engineDir() {
		if (typeof __flowEngineDir !== "undefined" && String(__flowEngineDir).trim() !== "") {
			return new File(String(__flowEngineDir));
		}
		return new File("_flow").getAbsoluteFile();
	}

	function projectDir() {
		if (executionState().projectDirOverride) {
			return new File(String(executionState().projectDirOverride));
		}
		if (typeof __flowProjectDir !== "undefined" && String(__flowProjectDir).trim() !== "") {
			return new File(String(__flowProjectDir));
		}
		return null;
	}

	function withProjectDir(dir, callback) {
		var previous = executionState().projectDirOverride;
		if (dir !== undefined && dir !== null && String(dir).trim() !== "") {
			executionState().projectDirOverride = String(dir);
		}
		try {
			return callback();
		} finally {
			executionState().projectDirOverride = previous;
		}
	}

	function currentActiveRequest() {
		return executionState().activeRequestFallback;
	}

	function withActiveRequest(request, callback) {
		var previous = executionState().activeRequestFallback;
		executionState().activeRequestFallback = request;
		try {
			return callback();
		} finally {
			executionState().activeRequestFallback = previous;
		}
	}

	function sourcePaths() {
		if (!sourceLayoutModule) sourceLayoutModule = loadEngineModule("source-layout.js");
		if (!currentSourcePaths) {
			// The live Java bridge owns the publication gate. Standalone/older bridges
			// retain the staged module default; request fields never select a layout.
			currentSourcePaths = typeof __flowSourceLayout !== "undefined"
				? sourceLayoutModule.create(String(__flowSourceLayout)) : sourceLayoutModule.current;
		}
		return currentSourcePaths;
	}

	function projectBlocksDir() {
		var dir = projectDir();
		return dir ? new File(dir, sourcePaths().path("blocks")) : null;
	}

	function projectTypesDir() {
		var dir = projectDir();
		return dir ? new File(dir, sourcePaths().path("types")) : null;
	}

	function projectFlowsDir() {
		var dir = projectDir();
		return dir ? new File(dir, sourcePaths().flows) : null;
	}

	function projectFragmentsDir() {
		var dir = projectDir();
		return dir ? new File(dir, sourcePaths().path("fragments")) : null;
	}

	function projectLibDir() {
		var dir = projectDir();
		return dir ? new File(dir, sourcePaths().path("lib")) : null;
	}

	function engineLibDir() {
		return new File(engineDir(), "lib");
	}

	function projectSchemasDir() {
		var dir = projectDir();
		return dir ? new File(dir, sourcePaths().path("schemas")) : null;
	}

	function parseRequest(requestJson) {
		return JSON.parse(String(requestJson || "{}"));
	}

	function compiledScriptCacheSize() {
		return compiledScriptCacheSizeValue;
	}

	function compiledScriptCacheInfo() {
		return {
			name: "compiledScripts",
			size: compiledScriptCacheSize(),
			limit: compiledScriptCacheLimit,
			hits: compiledScriptStats.hits,
			misses: compiledScriptStats.misses,
			evictions: compiledScriptStats.evictions,
			delegatedModuleEvaluations: delegatedModuleEvaluations
		};
	}

	function clearCompiledScriptCache() {
		compiledScriptCache = {};
		compiledScriptCacheSizeValue = 0;
		compiledScriptCacheClock = 0;
		compiledScriptStats.evictions++;
	}

	function evictOldestCompiledScript() {
		var oldestKey = null;
		var oldestUsedAt = Number.MAX_VALUE;
		Object.keys(compiledScriptCache).forEach(function (key) {
			var usedAt = Number(compiledScriptCache[key].usedAt || 0);
			if (oldestKey === null || usedAt < oldestUsedAt) {
				oldestKey = key;
				oldestUsedAt = usedAt;
			}
		});
		if (oldestKey !== null) {
			delete compiledScriptCache[oldestKey];
			compiledScriptCacheSizeValue = Math.max(0, compiledScriptCacheSizeValue - 1);
			compiledScriptStats.evictions++;
			return true;
		}
		return false;
	}

	function compiledScriptKey(source, sourceName, fingerprint) {
		sourceName = String(sourceName || "flow-script");
		fingerprint = fingerprint === undefined || fingerprint === null || String(fingerprint) === ""
			? sha256Hex(source)
			: String(fingerprint);
		return sourceName + "\n" + fingerprint;
	}

	// The file of a source named by its absolute path (a module, a library, a block script), null for a source of no file
	// (a draft checked while authoring, a frontend block): only the code of a file is kept compiled on disk.
	function sourceOrigin(sourceName) {
		var name = String(sourceName || "");
		return name !== "" && new File(name).isAbsolute() ? name : null;
	}

	// cx.compileString, through the disk cache of the engine for the code of a file (origin: its path)
	function compileSource(cx, source, sourceName, origin) {
		var suspension = providerDebuggerBridge ? JavascriptDebugger.suspendForFlow() : null;
		try {
		if (!privateDebug && bytecodeCacheBridge && origin) {
			return FlowEngineBridge.compileScript(cx, source, sourceName, String(origin));
		}
		return cx.compileString(source, sourceName, 1, null);
		} finally { if (suspension) suspension.close(); }
	}

	function compileScript(source, sourceName, fingerprint, origin) {
		source = String(source || "");
		var cx = RhinoContext.getCurrentContext();
		if (!cx || typeof cx.compileString !== "function") {
			return null;
		}
		var key = compiledScriptKey(source, sourceName, fingerprint);
		if (origin === undefined) origin = sourceOrigin(sourceName);
		if (sharedRuntime) return sharedRuntime.prepare("script:" + key, function () {
			return compileSource(cx, source, String(sourceName || "flow-script"), origin);
		});
		var cached = compiledScriptCache[key];
		if (cached) {
			compiledScriptStats.hits++;
			cached.usedAt = ++compiledScriptCacheClock;
			return cached.script;
		}
		compiledScriptStats.misses++;
		while (compiledScriptCacheSizeValue >= compiledScriptCacheLimit) {
			if (!evictOldestCompiledScript()) {
				break;
			}
		}
		cached = compileSource(cx, source, String(sourceName || "flow-script"), origin);
		compiledScriptCache[key] = {
			script: cached,
			usedAt: ++compiledScriptCacheClock
		};
		compiledScriptCacheSizeValue++;
		return cached;
	}

	function compiledScriptScope(cx) {
		var scope = cx.newObject(globalScope);
		if (typeof flowSummary !== "undefined") {
			scope.flowSummary = flowSummary;
		}
		// the classes of the JDK and of the engine, kept for the runtime, and those of the class path of the project of the
		// call, kept by generation (lib/rows.js: its Java kernel)
		scope.flowEngineClass = engineClass;
		scope.flowProjectClass = projectClass;
		return scope;
	}

	function evalCompiledSource(source, sourceName, fingerprint) {
		var suspension = providerDebuggerBridge ? JavascriptDebugger.suspendForFlow() : null;
		try {
		source = String(source || "");
		var cx = RhinoContext.getCurrentContext();
		if (privateDebug) {
			var scope = compiledScriptScope(cx);
			return JavascriptDebugger.compileProviderImplementation(source, debugSourceUrl(new File(String(sourceName))), scope);
		}
		if (cx && sharedModuleBridge &&
			String(sourceName || "").indexOf(canonicalPath(engineDir()) + "/modules/") === 0) {
			var exports = FlowEngineBridge.evalSharedModule(cx, compiledScriptScope(cx), source, String(sourceName));
			delegatedModuleEvaluations++;
			return exports;
		}
		var script = compileScript(source, sourceName, fingerprint);
		if (!cx || !script) {
			return eval(source);
		}
		return script.exec(cx, compiledScriptScope(cx));
		} finally { if (suspension) suspension.close(); }
	}

	function parseYamlSource(source, fallback) {
		source = String(source || "");
		if (source.trim() === "") {
			source = fallback;
		}
		// The tree of Jackson keeps an alias as the text of its name (columns: *cols became "cols"):
		// a document that may hold one is read with its aliases and merge keys resolved.
		if (source.length > YAML_INPUT_LIMIT) raise("YAML_INPUT_LIMIT", "YAML source exceeds the input character limit.");
		var root = readYamlTreeWithAliases(source);
		return JSON.parse(String(jsonMapper.writeValueAsString(root)));
	}

	// A YAML source whose aliases (*name) are replaced by the values of their anchors (&name), read by Jackson
	// as readTree reads any source, so that its scalars keep their typing; then the merge keys (<<: *base,
	// <<: [*a, *b]) are applied: the entries of the mapping win, then the merged mappings in their order.
	// The events of SnakeYAML carry the anchors of scalars, which the parser of Jackson does not report.
	var YAML_ALIAS_EVENT_LIMIT = 100000;
	var YAML_INPUT_LIMIT = 2097152, YAML_EXPANDED_LIMIT = 16777216, YAML_DEPTH_LIMIT = 100;
	function readYamlTreeWithAliases(source) {
		var snake = "org.yaml.snakeyaml.";
		var Event = engineClass(snake + "events.Event");
		var ScalarEvent = engineClass(snake + "events.ScalarEvent");
		var MappingStartEvent = engineClass(snake + "events.MappingStartEvent");
		var SequenceStartEvent = engineClass(snake + "events.SequenceStartEvent");
		var events = new (engineClass(snake + "Yaml"))().parse(new (engineClass("java.io.StringReader"))(String(source))).iterator();
		var output = [], anchors = {}, open = [], aliased = false, merges = false;
		var expanded = 0, depth = 0;
		function anchorless(event) {
			if (event.is(Event.ID.Scalar)) {
				return new ScalarEvent(null, event.getTag(), event.getImplicit(), event.getValue(), event.getStartMark(), event.getEndMark(), event.getScalarStyle());
			}
			if (event.is(Event.ID.MappingStart)) {
				return new MappingStartEvent(null, event.getTag(), event.getImplicit(), event.getStartMark(), event.getEndMark(), event.getFlowStyle());
			}
			return new SequenceStartEvent(null, event.getTag(), event.getImplicit(), event.getStartMark(), event.getEndMark(), event.getFlowStyle());
		}
		function emit(event) {
			if (event.is(Event.ID.MappingStart) || event.is(Event.ID.SequenceStart)) depth++;
			if (depth > YAML_DEPTH_LIMIT) raise("YAML_DEPTH_LIMIT", "YAML nesting exceeds the depth limit.");
			// Upper bound for escaped scalars, delimiters and indentation, before retaining or emitting them.
			var cost = 32 + depth * 2 + (event.is(Event.ID.Scalar) ? String(event.getValue()).length * 6 : 0)
				+ ((event.is(Event.ID.Scalar) || event.is(Event.ID.MappingStart) || event.is(Event.ID.SequenceStart)) ? String(event.getTag() || "").length * 12 : 0);
			if (cost > YAML_EXPANDED_LIMIT - expanded) raise("YAML_ALIAS_EXPANSION_LIMIT", "YAML aliases expand to more than the character budget.");
			expanded += cost;
			if (event.is(Event.ID.MappingEnd) || event.is(Event.ID.SequenceEnd)) depth--;
			if (output.length >= YAML_ALIAS_EVENT_LIMIT) {
				raise("YAML_ALIAS_EXPANSION_LIMIT", "YAML aliases expand to more than " + YAML_ALIAS_EVENT_LIMIT + " values.", null,
					"Write the repeated values once, or reference fewer aliases.");
			}
			output.push(event);
			open.forEach(function (recording) { recording.events.push(event); });
		}
		while (events.hasNext()) {
			var event = events.next();
			if (event.is(Event.ID.Alias)) {
				var name = String(event.getAnchor());
				if (!Object.prototype.hasOwnProperty.call(anchors, name)) {
					raise("YAML_ALIAS_UNKNOWN", "YAML alias *" + name + " has no anchor &" + name + " before it.", null,
						"Define the anchor (&" + name + ") on a value before the aliases that repeat it.");
				}
				aliased = true;
				anchors[name].forEach(emit);
				continue;
			}
			if (event.is(Event.ID.DocumentStart)) anchors = {};
			if (event.is(Event.ID.Scalar) && String(event.getValue()) === "<<" && event.getImplicit().canOmitTagInPlainScalar()) merges = true;
			var anchor = (event.is(Event.ID.Scalar) || event.is(Event.ID.MappingStart) || event.is(Event.ID.SequenceStart)) ? event.getAnchor() : null;
			if (anchor !== null && anchor !== undefined) {
				var plain = anchorless(event);
				if (event.is(Event.ID.Scalar)) {
					anchors[String(anchor)] = [plain];
				} else {
					open.push({ name: String(anchor), events: [], depth: 0 });
				}
				emit(plain);
				continue;
			}
			emit(event);
			if (event.is(Event.ID.MappingStart) || event.is(Event.ID.SequenceStart)) {
				open.forEach(function (recording) { recording.depth++; });
			} else if (event.is(Event.ID.MappingEnd) || event.is(Event.ID.SequenceEnd)) {
				for (var i = open.length - 1; i >= 0; i--) {
					if (open[i].depth === 0) {
						anchors[open[i].name] = open[i].events;
						open.splice(i, 1);
					} else {
						open[i].depth--;
					}
				}
			}
		}
		if (!aliased) {
			return yamlMapper.readTree(source);
		}
		var writer = new (engineClass("java.io.StringWriter"))();
		var options = new (engineClass(snake + "DumperOptions"))();
		options.setSplitLines(false);
		options.setWidth(1000000);
		options.setAllowUnicode(true);
		var emitter = new (engineClass(snake + "emitter.Emitter"))(writer, options);
		output.forEach(function (event) { emitter.emit(event); });
		var root = yamlMapper.readTree(String(writer.toString()));
		return merges ? applyYamlMergeKeys(root) : root;
	}

	function applyYamlMergeKeys(node) {
		if (node === null || !node.isContainerNode()) {
			return node;
		}
		var children = node.elements();
		while (children.hasNext()) applyYamlMergeKeys(children.next());
		if (!node.isObject() || !node.has("<<")) {
			return node;
		}
		var merged = node.remove("<<");
		var mappings = [];
		if (merged.isArray()) {
			var items = merged.elements();
			while (items.hasNext()) mappings.push(items.next());
		} else {
			mappings.push(merged);
		}
		mappings.forEach(function (mapping) {
			if (!mapping.isObject()) {
				raise("YAML_MERGE_INVALID", "A YAML merge key (<<) takes a mapping or a list of mappings.", null,
					"Merge an anchored mapping: <<: *base.");
			}
			var fields = mapping.fieldNames();
			while (fields.hasNext()) {
				var field = fields.next();
				if (!node.has(field)) node.set(field, mapping.get(field).deepCopy());
			}
		});
		return node;
	}

	function parseSource(flowSource) {
		var source = String(flowSource || "");
		if (source.trim() === "") {
			source = "version: 1\nnodes: []\n";
		}
		return canonicalFlowDefinition(parseYamlSource(source, "version: 1\nnodes: []\n"));
	}

	// Identity registries are intentionally private. JSON markers and ordinary
	// runtime handles cannot manufacture or duplicate a one-shot source.

	// A source read chunk by chunk (forEachChunk): the paged rows of an HTTP source, pulled when the next chunk is
	// asked. The cursor is a runtime handle, closed at the latest with its invocation.
	function createRowsCursor(ctx, spec) {
		if (!spec || !spec.http || !spec.limits) raise("ROW_CURSOR_PLAN", "A row cursor needs its http and limits.");
		var cursor = RowCursor.open(JSON.stringify({http:spec.http, limits:spec.limits, take:spec.take || 0}));
		return createRuntimeHandle(ctx, "row-cursor", cursor, {label:"row source", close:function (value) { value.close(); }});
	}

	// The next rows of a row cursor, at most size, as an array; null after the last row.
	function rowsCursorNext(ctx, handle, size) {
		if (handle.__flowHandleClosed === true) raise("ROW_CURSOR_CLOSED", "The row source is closed.");
		try {
			return runtimeHandleValue(handle, "row-cursor").next(size, globalScope);
		} catch (e) {
			// a failed page: the code and status of the source, never its URL nor a Java class
			var failure = e && e.javaException;
			if (failure instanceof RowStreamException) {
				ctx.throwFlow({code: String(failure.code()), message: "The row source could not be read.", status: Number(failure.status())});
			}
			throw e;
		}
	}

	// Where the rows emitted for a result field go: in stream through a spool when this root run's requester writes
	// streamed rows, else into an array of result, as if forEachChunk were not there.
	function openEmitSink(ctx, field, node) {
		field = String(field || "");
		if (!/^[A-Za-z_$][\w$]*$/.test(field) || ["error", "complete", "attr"].indexOf(field) !== -1) {
			ctx.throwFlow({code:"EMIT_FIELD_INVALID", message:"forEachChunk into must name a result field (not error, complete or attr).", status:400}, node);
		}
		var convertigoContext = null;
		try { convertigoContext = ctx.convertigoContext(); } catch (noContext) { convertigoContext = null; }
		var stream = false;
		try { stream = !ctx.parentRun && !!convertigoContext && convertigoContext.rowStreamAccepted === true; } catch (noField) { stream = false; }
		var state = initializeExecutionState();
		if (stream && !state.emitted) {
			// a relay to the servlet response when the requester can write it before the end of the run
			var spool = EmitSpool.open(convertigoContext, field, 1000000, 256 * 1024 * 1024);
			state.emitted = {field:field, spool:spool};
			return {
				stream: true,
				append: function (rows) { spool.append(rows, RhinoContext.getCurrentContext(), globalScope); },
				close: function () { ctx.write("result." + field, []); }
			};
		}
		var rows = [];
		return {
			stream: false,
			append: function (value) {
				if (Array.isArray(value)) { for (var i = 0; i < value.length; i++) rows.push(value[i]); }
				else if (value !== undefined && value !== null) rows.push(value);
			},
			close: function () { ctx.write("result." + field, rows); }
		};
	}

	function createRowsPlan(ctx, spec) {
		if (ctx.parentRun) raise("ROW_STREAM_NESTED", "A nested Flow must use a bounded materializing requester.");
		var transform = spec.transform || {}, names = transform.blocks || [], sources = {};
		if (!Array.isArray(names) || !names.length || names.length > 32) raise("ROW_STREAM_PLAN", "Declare bounded row transform blocks.");
		for (var i = 0; i < names.length; i++) {
			var name = String(names[i]), source = getBlockSource(ctx.blocks, name, {detail:"full"});
			if (source.implementationRuntime !== "rhino") raise("ROW_STREAM_BLOCK", "Row transforms require declared Rhino blocks.");
			Object.defineProperty(sources, name, {value:source.implementationSource, enumerable:true});
		}
		var libraries = transform.libraries || [];
		if (!Array.isArray(libraries) || libraries.length > 16) raise("ROW_STREAM_LIBRARIES", "Declare bounded producer libraries.");
		for (var l = 0; l < libraries.length; l++) {
			var library = safeFilePart(libraries[l]);
			sources["$lib." + library] = String(FileUtils.readFileToString(new File(engineDir(), "lib/" + library + ".js"), "UTF-8"));
		}
		var plan = {
			http:spec.http, limits:spec.limits, take:spec.take || 0, collect:spec.collect === true,
			transform:{blocks:sources, input:transform.input || {}, entry:String(transform.entry || ""), finish:String(transform.finish || ""),
				bootstrap:String(FileUtils.readFileToString(new File(engineDir(), "modules/row-producer-runtime.js"), "UTF-8"))}
		};
		// Pure row kernels the server may run in Java on each row, the blocks staying for the other cases
		var java = transform.java;
		if (java !== undefined && java !== null) {
			var steps = java.steps;
			if (spec.collect === true || !Array.isArray(steps) || !steps.length || steps.length > 8 || steps.some(function (step) {
				return !step || ["read", "select", "formatCells"].indexOf(step.operation) < 0 || !step.options || typeof step.options !== "object";
			}) || (java.metadata !== undefined && (!java.metadata || typeof java.metadata !== "object" || Array.isArray(java.metadata)))) {
				raise("ROW_STREAM_PLAN", "Java row transforms are bounded pure row kernels with object metadata.");
			}
			plan.transform.java = {steps:steps, metadata:java.metadata || {}};
		}
		// Copy while still in the invocation, so later mutations cannot alter authority.
		plan = normalizeTree(plan);
		var handle = createRuntimeHandle(ctx, "row-plan", null, {close:function (_, h) { initializeExecutionState().rowPlans.delete(h); }});
		initializeExecutionState().rowPlans.set(handle, plan);
		return handle;
	}
	function resultWithRows(ctx, handle, field, fields) {
		var plan = initializeExecutionState().rowPlans.get(handle);
		if (!plan || handle.__flowHandleClosed) raise("ROW_STREAM_CONSUMED", "Expected an unconsumed registered row plan.");
		initializeExecutionState().rowPlans.delete(handle); closeRuntimeHandle(ctx, handle);
		plan.field = String(field || "data"); plan.fields = normalizeTree(fields || {});
		var result = normalizeTree(plan.fields);
		Object.defineProperty(result, plan.field, {value:[], enumerable:true});
		initializeExecutionState().rowResults.set(result, plan);
		ctx.returnValue(result);
		return result;
	}

	function response(value, rejectRuntimeHandlesAt, functionProfile, detach) {
		if (value instanceof DescribedTreeText) {
			if (!detach && !functionProfile && !initializeExecutionState().emitted) {
				return value.text;
			}
			value = JSON.parse(value.text);
		}
		var sanitizeStarted = functionProfile ? JavaSystem.nanoTime() : 0;
		var payload = value || {};
		var emitted = initializeExecutionState().emitted;
		if (emitted) {
			initializeExecutionState().emitted = null;
			if (payload.ok === true && detach && typeof detach.emitted === "function") {
				return detach.emitted(payload, emitted.field, emitted.spool, function (value, seen) { return sanitizeSerializableRuntimeValue(value, "emitted result", seen); });
			}
			if (emitted.spool.committed()) {
				// the rows already sent stay: the error ends the response, incomplete
				var error = payload.error || {};
				try {
					emitted.spool.fail(JsonValues.object("code", String(error.code || "FLOW_ERROR"),
						"message", String(error.message || "The streamed result could not complete."), "status", Number(error.status) || 500));
				} catch (gone) {
					// the client is gone: the error of the run stays the one reported
				}
			}
			emitted.spool.close();
		}
		var rowPlan = payload.ok === true && payload.result && initializeExecutionState().rowResults.get(payload.result);
		if (rowPlan) {
			initializeExecutionState().rowResults.delete(payload.result);
			if (!detach || typeof detach.rows !== "function") raise("ROW_STREAM_UNAVAILABLE", "This bridge does not support bounded row results.");
			return detach.rows(payload, rowPlan, function (value, seen) { return sanitizeSerializableRuntimeValue(value, "row result", seen); });
		}

		var internalProfile = functionProfile && payload.profile ? payload.profile : null;
		if (internalProfile) {
			delete payload.profile;
		}
		// A bridge exposing this capability owns one fused policy/copy walk.
		// Older bridges and standalone callers keep the existing JS policy.
		if (detach && typeof detach.sanitize === "function") {
			if (internalProfile) {
				functionProfile.responseMode = "object";
				functionProfile.responseSanitizeMode = "fused";
				internalProfile.functionCall = functionProfile;
				payload.profile = internalProfile;
			}
			return detach.sanitize(payload, function (value, seen) {
				return rejectRuntimeHandlesAt ? sanitizeSerializableRuntimeValue(value, rejectRuntimeHandlesAt, seen)
					: sanitizeRuntimeValue(value, seen);
			});
		}
		payload = rejectRuntimeHandlesAt
			? sanitizeSerializableRuntimeValue(payload, rejectRuntimeHandlesAt)
			: sanitizeRuntimeValue(payload);
		if (detach) {
			if (internalProfile) {
				functionProfile.responseSanitizeMs = Number(JavaSystem.nanoTime() - sanitizeStarted) / 1000000;
				functionProfile.responseMode = "object";
				internalProfile.functionCall = functionProfile;
				payload.profile = internalProfile;
			}
			// Execute the Java copy inside flowRunCall's error boundary. Nothing
			// belonging to this realm may be used after the bridge releases it.
			return detach(payload);
		}
		if (internalProfile) {
			functionProfile.responseSanitizeMs = Number(JavaSystem.nanoTime() - sanitizeStarted) / 1000000;
			var stringifyMarkerName = "__flowProfileStringifyPlaceholder_4072209";
			var stringifyMarkerValue = "pending";
			functionProfile[stringifyMarkerName] = stringifyMarkerValue;
			internalProfile.functionCall = functionProfile;
			payload.profile = internalProfile;
			var stringifyStarted = JavaSystem.nanoTime();
			var encoded = JSON.stringify(payload);
			var stringifyMs = Number(JavaSystem.nanoTime() - stringifyStarted) / 1000000;
			return encoded.replace('"' + stringifyMarkerName + '":"' + stringifyMarkerValue + '"',
				'"responseStringifyMs":' + String(stringifyMs));
		}
		return JSON.stringify(payload);
	}

	// The error a run answers its requester always holds details, empty text by default, as the error step of a sequence:
	// the SDK reads an error by its code, message and details.
	function requesterError(result) {
		if (result && result.error && typeof result.error === "object" && (result.error.details === undefined || result.error.details === null)) {
			result.error.details = "";
		}
		return result;
	}

	function failure(operation, error) {
		var out = {
			ok: false,
			error: {
				code: String(error.code || "FLOW_ENGINE_ERROR"),
				operation: operation,
				path: String(error.path || ""),
				message: String(error.message || error),
				hint: error.hint ? String(error.hint) : ""
			}
		};
		if (error.status !== undefined && error.status !== null && error.status !== "") {
			out.error.status = Number(error.status);
		}
		if (error.details !== undefined && error.details !== null) {
			out.error.details = normalizeTree(error.details);
		}
		if (error.fields) {
			Object.keys(error.fields).forEach(function (key) {
				if (!(key in out.error) && !reservedErrorField(key)) out.error[key] = normalizeTree(error.fields[key]);
			});
		}
		return out;
	}

	// The run of a developer: in the Studio, or for a session of the administration that may change the projects of a server
	// with its web Studio (learnResultSchema, which the host sets after checking its roles: never read from the inputs)
	function studioRun(request) {
		if (request && request.learnResultSchema === true) return true;
		try { return Packages.com.twinsoft.convertigo.engine.Engine.isStudioMode() === true; } catch (standalone) { return false; }
	}

	// For a developer, the error of a run names the FlowScript line of its node (sourceLine): the source is read again on the
	// error only, since a run executes a plan without lines. A human goes from the error to the statement (audit 11/12).
	// A block that calls another one (entity.list, sql.query) fails in a node of its own, "call:sql.query": the line and the
	// path are those of the step of the Flow around it.
	// thrown: the error caught, if any. An error from a called Flow names a node of that Flow: the line is the one of the
	// call in this Flow (__flowCallPath, flow-runtime-service). The implicit names are those of the run (its session).
	function addSourceLine(envelope, request, thrown) {
		try {
			var error = envelope && envelope.ok === false && envelope.error;
			// flowCodeRun names the source it ran (its session name, the working copy read without code)
			var ran = thrown && thrown.__flowRunSource;
			var source = ran ? ran.code : request && (request.flowSource !== undefined && request.flowSource !== null ? request.flowSource : request.code);
			if (!error || !error.path || error.sourceLine !== undefined || source === undefined || source === null || !studioRun(request)) return envelope;
			source = String(source);
			if (!isFlowScriptSource(source)) return envelope;
			var path = thrown && thrown.__flowCallPath ? String(thrown.__flowCallPath) : String(error.path);
			var name = String(ran && ran.name || request.name || request.flowName || "Flow");
			var definition = withProjectDir(request.projectDir, function () {
				return parseFlowScript(loadBlocks(), source, { nameSession: name, onlyExisting: true });
			});
			var steps = thrown && thrown.__flowSteps || [], node = null;
			for (var i = steps.length - 1, inner = definition; inner && i >= 0; i--) {
				inner = nodeOfPath(node ? nodeSlots(node) : definition, steps[i]);
				node = inner || node;
			}
			node = node || nodeOfPath(definition, path);
			var line = node ? Number(node.__flowScriptLine) : 0;
			if (line > 0) {
				error.sourceLine = line;
				error.path = nodePath(node);
				// The message of an error of the runtime itself says it too, with the step as the tree shows it; the message of a
				// throw of the Flow is its own
				if (error.code === "FLOW_ENGINE_ERROR" && !/\bline \d+\b/.test(String(error.message || ""))) {
					error.message = String(error.message || "") + " (step \"" +
						flowTreeService().stepText(node, loadBlocks(), flowTreeServiceEnv()) + "\", line " + line + ")";
				}
			}
		} catch (unreadable) {}
		return envelope;
	}

	function nodeOfPath(value, path) {
		if (!value || typeof value !== "object") return null;
		if (Array.isArray(value)) {
			for (var i = 0; i < value.length; i++) { var inItem = nodeOfPath(value[i], path); if (inItem) return inItem; }
			return null;
		}
		if (value.__flowScriptLine > 0 && nodePath(value) === path) return value;
		return nodeOfPath(nodeSlots(value), path);
	}
	function nodeSlots(node) { return Object.keys(node).map(function (key) { return node[key]; }); }

	// throw { code, message, status, line: 3 }: names beside the block contract go to the top of
	// the error; the envelope's own names cannot be replaced.
	function reservedErrorField(key) {
		key = String(key);
		return ["code", "message", "details", "path", "stack", "operation", "hint", "status"].indexOf(key) >= 0 ||
			key.indexOf("__") === 0 || key.indexOf("convertigo.") === 0 || key.charAt(0) === "$";
	}

	function raise(code, message, node, hint) {
		var error = new Error(message);
		error.code = code;
		error.path = node ? nodePath(node) : "";
		error.hint = hint || "";
		throw error;
	}

	// flags.applicative: an application error (http-flow-failure.js), answered 200 with its envelope when it has no status.
	function throwFlowError(options, node, flags) {
		options = options || {};
		var error = new Error(String(options.message || "Flow error"));
		error.code = String(options.code || "FLOW_THROW");
		error.path = node ? nodePath(node) : "";
		error.hint = options.hint ? String(options.hint) : "";
		error.status = options.status;
		error.details = options.details;
		Object.keys(options).forEach(function (key) {
			if (reservedErrorField(key) || options[key] === undefined) return;
			error.fields = error.fields || {};
			error.fields[key] = options[key];
		});
		if (flags && flags.applicative === true) loadEngineModule("http-flow-failure.js").markApplication(error);
		throw error;
	}

	function nodePath(node) {
		return flowNodeUtils().nodePath(node);
	}

	function nodeProps(node) {
		return flowNodeUtils().nodeProps(node);
	}

	function nodeOutputPath(node) {
		return flowNodeUtils().nodeOutputPath(node);
	}

	function nodeEngineProperties(node, outputs) {
		return flowNodeUtils().enginePropertiesFor(node, outputs);
	}

	function isFlowNodeLike(value) {
		return flowNodeUtils().isFlowNodeLike(value);
	}

	function canonicalFlowNode(node) {
		return flowNodeUtils().canonicalFlowNode(node, flowNodeEnv());
	}

	function canonicalFlowDefinition(definition) {
		return flowNodeUtils().canonicalFlowDefinition(definition, flowNodeEnv());
	}

	function flowNodeUtils() {
		if (flowNodeUtilsModule) {
			return flowNodeUtilsModule;
		}
		flowNodeUtilsModule = loadEngineModule("flow-node-utils.js");
		return flowNodeUtilsModule;
	}

	function flowNodeEnv() {
		return {
			normalizeTree: normalizeTree
		};
	}

	function scopePathUtils() {
		return loadEngineModule("scope-path-utils.js");
	}

	function scopePathEnv() {
		return {
			scopeNames: scopeNames,
			raise: raise,
			assertNoRuntimeHandle: assertNoRuntimeHandle
		};
	}

	function destinationContract() {
		return loadEngineModule("destination-contract.js");
	}

	function scopeWriteEnv() {
		var env = scopePathEnv();
		env.destinationContract = destinationContract();
		return env;
	}

	function isScopePath(value) {
		return scopePathUtils().isScopePath(value, scopePathEnv());
	}

	function readObjectPath(root, path) {
		return scopePathUtils().readObjectPath(root, path);
	}

	function objectPathParts(path) {
		return scopePathUtils().objectPathParts(path);
	}

	function readScopePath(scopes, path) {
		return scopePathUtils().readScopePath(scopes, path, scopePathEnv());
	}

	function jsValue(value) {
		return runtimeHandleUtils().jsValue(value, runtimeHandleEnv());
	}

	function isRuntimeHandle(value) {
		return runtimeHandleUtils().isHandle(value);
	}

	function runtimeHandleType(value) {
		return runtimeHandleUtils().type(value);
	}

	function runtimeHandleSummary(value) {
		return runtimeHandleUtils().summary(value);
	}

	function sanitizeRuntimeValue(value, seen) {
		var allocation = executionState().allocationProfiler ? executionState().allocationProfiler.open("boundary", "sanitizeRuntimeValue", "") : null;
		try { return runtimeHandleUtils().sanitize(value, runtimeHandleEnv(), seen); } finally { if (allocation) allocation.close(); }
	}

	function sanitizeSerializableRuntimeValue(value, where, seen) {
		var allocation = executionState().allocationProfiler ? executionState().allocationProfiler.open("boundary", "sanitizeSerializableRuntimeValue", "") : null;
		try { return runtimeHandleUtils().sanitizeSerializable(value, where, runtimeHandleEnv(), seen); } finally { if (allocation) allocation.close(); }
	}

	function containsRuntimeHandle(value, seen) {
		return runtimeHandleUtils().contains(value, runtimeHandleEnv(), seen);
	}

	function assertNoRuntimeHandle(value, where) {
		var allocation = executionState().allocationProfiler ? executionState().allocationProfiler.open("boundary", "handle-check", "") : null;
		try { runtimeHandleUtils().assertSerializable(value, where, runtimeHandleEnv()); } finally { if (allocation) allocation.close(); }
	}

	function normalizeTree(value, preserveHandles) {
		var allocation = executionState().allocationProfiler ? executionState().allocationProfiler.open("boundary", "normalizeTree", "") : null;
		try { return runtimeHandleUtils().normalize(value, runtimeHandleEnv(), preserveHandles === true); } finally { if (allocation) allocation.close(); }
	}

	function mergedContext(base, override) {
		return runtimeHandleUtils().mergedContext(base, override);
	}

	function joinPath(base, leaf) {
		return scopePathUtils().joinPath(base, leaf);
	}

	function schemaValueType(value) {
		return schemaUtils().valueType(value);
	}

	function mergeSchema(left, right) {
		return schemaUtils().merge(left, right);
	}

	function inferSchema(value, depth) {
		return schemaUtils().infer(value, depth || 0, schemaUtilsEnv());
	}

	function isSchemaMetaKey(key) {
		return schemaUtils().isMetaKey(key);
	}

	function isLeafSchema(value) {
		return schemaUtils().isLeaf(value);
	}

	function schemaPaths(schema, prefix) {
		return schemaUtils().paths(schema, prefix, schemaUtilsEnv());
	}

	function schemaSimpleType(schema) {
		return schemaUtils().simpleType(schema, schemaUtilsEnv());
	}

	function schemaArrayPaths(schema, prefix) {
		return schemaUtils().arrayPaths(schema, prefix, schemaUtilsEnv());
	}

	function schemaLeafEntries(schema, prefix) {
		return schemaUtils().leafEntries(schema, prefix, schemaUtilsEnv());
	}

	function schemaAtPath(schema, path) {
		return schemaUtils().atPath(schema, path, schemaUtilsEnv());
	}

	function unwrapDocumentSchema(schema) {
		return schemaUtils().unwrapDocument(schema, schemaUtilsEnv());
	}

	function hasSchemaContent(schema) {
		return schemaUtils().hasContent(schema);
	}

	function schemaScore(schema) {
		return schemaUtils().score(schema, schemaUtilsEnv());
	}

	function assignSchemaAtPath(root, path, schema) {
		return schemaUtils().assignAtPath(root, path, schema);
	}

	function itemSchema(schema) {
		return schemaUtils().item(schema);
	}

	function writeScopePath(scopes, path, value) {
		return scopePathUtils().writeScopePath(scopes, path, value, scopeWriteEnv());
	}

	function compileWriteScopePath(path) {
		var write = scopePathUtils().compileWriteScopePath(path, scopeWriteEnv());
		return function (ctx, value) {
			return write(ctx.scopes, value);
		};
	}

	function isStructuredValue(value) {
		return expressionUtils().isStructuredValue(value);
	}

	function renderTemplate(template, ctx) {
		return expressionUtils().renderTemplate(template, ctx, expressionUtilsEnv());
	}

	function renderValue(value, ctx) {
		return expressionUtils().renderValue(value, ctx, expressionUtilsEnv());
	}

	function renderTemplateTree(ctx, value) {
		return expressionUtils().renderTree(ctx, value, expressionUtilsEnv());
	}

	function literalValue(value) {
		return expressionUtils().literalValue(value, expressionUtilsEnv());
	}

	function expressionFunctions() {
		return expressionUtils().expressionFunctions(expressionUtilsEnv());
	}

	function tokenizeExpression(source) {
		return expressionUtils().parse(source, expressionUtilsEnv());
	}

	function evaluateExpression(ctx, source) {
		return expressionUtils().evaluate(ctx, source, expressionUtilsEnv());
	}

	function compileExpression(source) {
		return expressionUtils().compile(source, expressionUtilsEnv());
	}

	function compileTemplateTree(value) {
		return expressionUtils().compileTemplate(value, expressionUtilsEnv());
	}

	function inputValue(ctx, props, fallback) {
		if (props.value !== undefined) {
			return renderTemplateTree(ctx, literalValue(props.value));
		}
		return fallback;
	}

	function scopeReferenceUtils() {
		return loadEngineModule("scope-reference-utils.js");
	}

	function templateSyntax() {
		return loadEngineModule("template-syntax.js");
	}

	function scopeReferenceEnv() {
		return {
			templateSyntax: templateSyntax(),
			isScopePath: isScopePath,
			scopeNames: scopeNames
		};
	}

	function addUnique(items, value) {
		return scopeReferenceUtils().addUnique(items, value);
	}

	function createUniqueAdder() {
		return scopeReferenceUtils().createUniqueAdder();
	}

	function collectScopeRefs(value, refs) {
		return scopeReferenceUtils().collectScopeRefs(value, refs, scopeReferenceEnv());
	}

	function collectExpressionRefs(value, refs) {
		return scopeReferenceUtils().collectExpressionRefs(value, refs, scopeReferenceEnv());
	}

	function collectTemplateRefs(value, refs) {
		return scopeReferenceUtils().collectTemplateRefs(value, refs, scopeReferenceEnv());
	}

	function exactTemplateExpression(value) {
		return scopeReferenceUtils().exactTemplateExpression(value, scopeReferenceEnv());
	}

	function collectConfigKeys(value, keys) {
		return scopeReferenceUtils().collectConfigKeys(value, keys);
	}

	function projectConfigService() {
		return loadEngineModule("project-config-service.js");
	}

	function projectConfigEnv() {
		return {
			sources: sourceView(currentActiveRequest()),
			sourcePaths: sourcePaths(),
			File: File,
			FileUtils: FileUtils,
			globalScope: globalScope,
			engineDir: engineDir,
			projectDir: projectDir,
			parseYamlSource: parseYamlSource,
			jsValue: jsValue,
			normalizeTree: normalizeTree,
			collectConfigKeys: collectConfigKeys,
			canonicalPath: canonicalPath,
			fileFingerprint: fileFingerprint,
			readRuntimeCache: readRuntimeMapCache,
			writeRuntimeCache: writeRuntimeMapCache,
			configDefinitionCache: runtimeState.caches.configDefinitions,
			// configuration parents: the Flow projects a project references, in the order of its references
			referencedProjectRoots: function (root) {
				return catalogLoaderService().referencedProjectRoots(catalogLoaderEnv(), sourcePaths().root, root);
			},
			projectNameForRoot: projectNameForRoot,
			engineProviderName: function () {
				return flowProviderName(engineDir(), "lib_flow_engine");
			}
		};
	}

	function readGlobalValue(name) {
		return projectConfigService().readGlobalValue(name, projectConfigEnv());
	}

	function projectEngineFile() {
		return projectConfigService().projectEngineFile(projectConfigEnv());
	}

	function loadProjectEngineDefinition() {
		if (sharedRuntime) return sharedRuntime.prepare("project-config:" + String(projectDir() || ""), function () {
			return flowExecutionSnapshotService().freeze(projectConfigService().loadProjectEngineDefinition(projectConfigEnv()));
		});
		return projectConfigService().loadProjectEngineDefinition(projectConfigEnv());
	}

	function authoringSettings() {
		return projectConfigService().authoringSettings(projectConfigEnv());
	}

	function effectiveConfig(request, definition, projectEngine) {
		return projectConfigService().effectiveConfig(request, definition, projectEngine, projectConfigEnv());
	}

	// The configuration of a running Flow, its Convertigo symbols resolved (see resolveConfigSymbols). A shared runtime
	// resolves it once for the revision, while the global symbols do not change, when no layer comes from the request
	// itself: the merge of the layers and the symbols are the same for every request.
	function runtimeEffectiveConfig(request, definition, projectEngine) {
		// The environment of a resolution (sources view, loaders) is built only when the configuration is resolved:
		// a Flow, or a Flow called by another of its project, that finds its resolved configuration does not build it.
		function resolutionEnv() {
			var env = projectConfigEnv();
			env.compileSymbols = compileConfigSymbols;
			env.requestRootLayer = requestRootLayer;
			return env;
		}
		var service = projectConfigService();
		if (!runtimeConfigs || !request || request.config !== undefined || !request.flowQName || requestRootLayer(request) !== undefined) {
			return service.runtimeConfig(request, definition, projectEngine, resolutionEnv());
		}
		var key = String(projectDir() || "") + "|" + String(request.flowQName) + "|" + service.taggedConfigNames(request, projectEngine).join("\n");
		var symbols = String(sharedRuntime.symbolsGeneration());
		var config = runtimeConfigs.read(key, symbols);
		return config !== null ? config
			: runtimeConfigs.write(key, symbols, flowExecutionSnapshotService().freeze(service.runtimeConfig(request, definition, projectEngine, resolutionEnv())));
	}

	var REQUEST_ROOT_ATTRIBUTE = "convertigo.flow.requestProjectConfig";

	// The project the HTTP request of the running Flow targets (the context of the requester the servlet or the URL
	// Mapper operation runs, else the __project parameter or the /projects/<name>/ URL), when it is another project
	// than the Flow's: { project, config } with the configuration that project sets
	// itself (default, then the named configurations of the tags of the requested requestable), or undefined. It is
	// computed once per HTTP request (request attribute), and never without a live request (tests, scheduled jobs).
	function requestRootLayer(request) {
		var convertigoContext = typeof context === "undefined" ? null : context;
		var http = null;
		try {
			http = convertigoContext ? convertigoContext.httpServletRequest : null;
		} catch (e) {
			http = null;
		}
		if (!http) {
			return undefined;
		}
		var requested = "";
		var sequence = "";
		try {
			// the requester the servlet or the URL Mapper operation runs for this HTTP request: its context names the
			// requested project and sequence, whatever the URL (/projects/..., /api/...)
			var requester = http.getAttribute("convertigo.requester");
			var requesterContext = requester ? requester.context : null;
			if (requesterContext && requesterContext.projectName) {
				requested = String(requesterContext.projectName);
				sequence = requesterContext.sequenceName ? String(requesterContext.sequenceName) : "";
			}
		} catch (e) {
			requested = "";
		}
		try {
			if (!requested) {
				var parameter = http.getParameter("__project");
				if (parameter != null) {
					requested = String(parameter);
				} else {
					var matched = /\/projects\/([^\/]+)\//.exec(String(http.getRequestURI()));
					requested = matched ? String(matched[1]) : "";
				}
				sequence = String(http.getParameter("__sequence") || "");
			}
		} catch (e) {
			requested = requested || "";
		}
		if (!requested || requested === currentProjectName(request)) {
			return undefined;
		}
		var stored = http.getAttribute(REQUEST_ROOT_ATTRIBUTE);
		if (stored != null) {
			var parsed = JSON.parse(String(stored));
			if (parsed.project === requested) {
				return parsed.config ? parsed : undefined;
			}
		}
		var layer = null;
		var root = loadedProjectRootForName(requested) || (projectDir() ? new File(projectDir().getParentFile(), requested) : null);
		var engineFile = root ? new File(root, sourcePaths().path("engine.yaml")) : null;
		if (engineFile && engineFile.isFile()) {
			var definition = parseYamlSource(String(FileUtils.readFileToString(engineFile, "UTF-8")), "version: 1\n") || {};
			var tagContext = requestRootTagContext(requested);
			var rootRequest = { project: requested, flowQName: sequence ? requested + "." + sequence : "", tagContext: tagContext };
			layer = projectConfigService().projectConfig(rootRequest, definition, projectConfigEnv());
		}
		var value = { project: requested, config: layer && Object.keys(layer).length ? layer : null };
		http.setAttribute(REQUEST_ROOT_ATTRIBUTE, JSON.stringify(value));
		return value.config ? value : undefined;
	}

	function requestRootTagContext(projectName) {
		try {
			var manager = EngineClass.theApp.databaseObjectsManager;
			var project = manager.getOriginalProjectByName(String(projectName), false);
			if (!project) {
				return null;
			}
			return JSON.parse(String(TagManager.get().runContext(project)));
		} catch (e) {
			return null;
		}
	}

	var reportedUndefinedSymbols = new ConcurrentHashMap();

	// @return the text with its ${name} / ${name=default} global symbols replaced by the server, as the properties of
	//         the Convertigo objects are; an undefined symbol without default becomes empty and is logged once. Without
	//         the Convertigo engine (standalone tests) the text stays as it is.
	function compileConfigSymbols(text) {
		var manager = null;
		try {
			var app = EngineClass.theApp;
			manager = app ? app.databaseObjectsManager : null;
		} catch (ignoredStandalone) {
			manager = null;
		}
		// without the Convertigo engine (standalone tests) the classes resolve to Java packages, not objects
		if (!manager || !sharedRuntime && typeof manager["getCompiledValue(java.lang.String)"] !== "function") {
			return text;
		}
		try {
			return String(sharedRuntime ? sharedRuntime.compileSymbols(String(text))
				: manager["getCompiledValue(java.lang.String)"](String(text)));
		} catch (e) {
			var undefinedSymbols = e && e.javaException;
			if (!(undefinedSymbols instanceof UndefinedSymbolsException)) {
				throw e;
			}
			var names = [];
			var iterator = undefinedSymbols.undefinedSymbols().iterator();
			while (iterator.hasNext()) {
				var name = String(iterator.next());
				if (reportedUndefinedSymbols.putIfAbsent(name, true) === null) {
					names.push(name);
				}
			}
			if (names.length) {
				EngineClass.logEngine.warn("Flow configuration: undefined global symbol(s) "
					+ names.join(", ") + ", replaced by an empty value. Declare them in the global symbols, or give a default: ${name=default}.");
			}
			return String(undefinedSymbols.incompletValue());
		}
	}

	function configurationDefinitions(projectEngine) {
		return projectConfigService().configurationDefinitions(projectEngine);
	}

	function snapshot(value) {
		return runtimeHandleUtils().snapshot(value, runtimeHandleEnv());
	}

	function createRuntimeHandle(ctx, type, value, options) {
		return runtimeHandleUtils().create(ctx, type, value, options);
	}

	function closeRuntimeHandle(ctx, handle) {
		return runtimeHandleUtils().close(ctx, handle, runtimeHandleEnv());
	}

	function closeRuntimeHandles(ctx) {
		runtimeHandleUtils().closeAll(ctx, runtimeHandleEnv());
	}

	function runtimeHandleValue(handle, expectedType) {
		return runtimeHandleUtils().value(handle, expectedType, runtimeHandleEnv());
	}

	function runtimeHandleApi() {
		return {
			assertSerializable: assertNoRuntimeHandle,
			closeAll: closeRuntimeHandles,
			isHandle: isRuntimeHandle,
			summary: runtimeHandleSummary,
			create: createRuntimeHandle,
			value: runtimeHandleValue,
			close: closeRuntimeHandle
		};
	}

	function canonicalPath(file) {
		try {
			return canonicalPathOf(file);
		} catch (e) {
			return String(file.getAbsolutePath());
		}
	}

	// Within a read-only call (see MEMOIZED_FINGERPRINT_OPERATIONS), a path is canonicalized once: a tree asked it
	// for the source, the drafts and the property types of every node, a native call per path component (remote on
	// a network file system).
	function canonicalPathOf(file) {
		var memo = callFingerprints.get();
		if (!memo) {
			return String(file.getCanonicalPath());
		}
		var key = "canonical:" + String(file.getAbsolutePath());
		var known = memo.get(key);
		if (known != null) {
			return String(known);
		}
		var computed = String(file.getCanonicalPath());
		memo.put(key, computed);
		return computed;
	}

	function createRuntimeCacheState() {
		return cacheUtils().createValueState();
	}

	function createRuntimeMapCacheState() {
		return cacheUtils().createMapState();
	}

	function createRuntimeBoundedMapCacheState(limit) {
		return cacheUtils().createBoundedMapState(limit);
	}

	function readSourceFile(file) {
		return sharedModuleBridge ? String(FlowEngineBridge.readSourceFile(file))
			: String(FileUtils.readFileToString(file, "UTF-8"));
	}

	function loadBootstrapModule(name) {
		var file = engineModuleFile(name);
		if (!file.isFile()) {
			raise("MISSING_ENGINE_MODULE", "Flow engine module not found: " + file.getAbsolutePath());
		}
		var source = readSourceFile(file);
		var sourceName = canonicalPath(file);
		var fingerprint = file.lastModified() + ":" + file.length();
		var module = evalCompiledSource(source, sourceName, fingerprint);
		if (!module || typeof module !== "object") {
			raise("INVALID_ENGINE_MODULE", "Invalid Flow engine module: " + file.getAbsolutePath(),
				null, "A Flow engine module must evaluate to an object.");
		}
		module.__flowFile = String(file.getAbsolutePath());
		return module;
	}

	function cacheUtils() {
		if (cacheUtilsModule) {
			return cacheUtilsModule;
		}
		cacheUtilsModule = loadBootstrapModule("cache-utils.js");
		return cacheUtilsModule;
	}

	function fingerprintUtils() {
		if (fingerprintUtilsModule) {
			return fingerprintUtilsModule;
		}
		fingerprintUtilsModule = loadBootstrapModule("fingerprint-utils.js");
		return fingerprintUtilsModule;
	}

	function fingerprintEnv() {
		return {
			Arrays: Arrays,
			canonicalPath: canonicalPath,
			nativeDirectoryFingerprint: nativeDirectoryFingerprint
		};
	}

	// Whether the Java fingerprints of lib_flow_engine (libs/src) are seen by the packages of the project of the call
	// (engine 8.5 and later, its libraries compiled), by generation: only booleans are kept, never the classes of a
	// generation, which would keep it in memory
	var nativeFingerprintsByGeneration = new ConcurrentHashMap();

	// @return the fingerprint of a directory computed in Java, null when the classes are not there (the JS walk then
	//         computes the same string)
	function nativeDirectoryFingerprint(dir) {
		var generation = typeof __flowGenerationId === "undefined" ? "" : String(__flowGenerationId);
		var known = nativeFingerprintsByGeneration.get(generation);
		if (known !== null && String(known) === "false") {
			return null;
		}
		try {
			var fingerprints = projectClass("com.convertigo.libflowengine.Fingerprints");
			if (fingerprints === null || typeof fingerprints.directory !== "function") {
				throw new Error("not compiled");
			}
			if (known === null) {
				rememberNativeFingerprints(generation, true);
			}
			if (sharedModuleBridge) {
				return String(FlowEngineBridge.serverDirectoryFingerprint(dir, function () { return String(fingerprints.directory(String(dir.getPath()))); }));
			}
			return String(fingerprints.directory(String(dir.getPath())));
		} catch (e) {
			rememberNativeFingerprints(generation, false);
			return null;
		}
	}

	function rememberNativeFingerprints(generation, available) {
		if (nativeFingerprintsByGeneration.size() > 256) nativeFingerprintsByGeneration.clear();
		nativeFingerprintsByGeneration.put(generation, JavaBoolean.valueOf(available));
	}

	function readRuntimeCache(cache, key) {
		return cacheUtils().readValue(cache, key);
	}

	function writeRuntimeCache(cache, key, value, label) {
		return cacheUtils().writeValue(cache, key, value, label);
	}

	function readRuntimeMapCache(cache, key, fingerprint) {
		return cache && cache.limit
			? cacheUtils().readBoundedMap(cache, key, fingerprint)
			: cacheUtils().readMap(cache, key, fingerprint);
	}

	function writeRuntimeMapCache(cache, key, fingerprint, value, label) {
		return cache && cache.limit
			? cacheUtils().writeBoundedMap(cache, key, fingerprint, value, label)
			: cacheUtils().writeMap(cache, key, fingerprint, value, label);
	}

	function readRuntimeBoundedMapCache(cache, key, fingerprint) {
		return cacheUtils().readBoundedMap(cache, key, fingerprint);
	}

	function writeRuntimeBoundedMapCache(cache, key, fingerprint, value, label) {
		return cacheUtils().writeBoundedMap(cache, key, fingerprint, value, label);
	}

	function resetRuntimeModuleCaches() {
		cacheUtilsModule = null;
		fingerprintUtilsModule = null;
		flowNodeUtilsModule = null;
		sourceLayoutModule = null;
		currentSourcePaths = null;
		expressionUtilsModule = null;
		runtimeHandleUtilsModule = null;
		iconServiceModule = null;
		flowRuntimeServiceModule = null;
		runPlanHeadServiceModule = null;
		frontendProviderServiceModule = null;
		flowRuntimeServiceEnvInstance = null;
		runPlanHeadEnvInstance = null;
		clearCompiledScriptCache();
	}

	function runtimeCacheService() {
		return loadEngineModule("runtime-cache-service.js");
	}

	function runtimeCacheEnv() {
		return {
			runtimeState: runtimeState,
			cacheUtils: cacheUtils(),
			projectDir: projectDir,
			canonicalPath: canonicalPath,
			engineDir: engineDir,
			Thread: Packages.java.lang.Thread,
			globalScope: globalScope,
			resetModuleCaches: resetRuntimeModuleCaches,
			compiledScriptCacheInfo: compiledScriptCacheInfo,
			flowSnapshotStats: runtimeState.flowSnapshotStats,
			providerDebugging: providerDebugging,
			blockDebugSignal: blockDebugSignal,
			beforeDebugBlock: beforeDebugBlock,
			debugPlan: debugPlan,
			debugBlock: debugBlock,
			clearCompiledScriptCache: clearCompiledScriptCache,
			clearPersistentFrontendDocuments: clearPersistentFrontendDocuments,
			clearVirtualDefinitions: clearVirtualDefinitions,
			frontendDocumentServerCount: frontendDocumentServerCount,
			clearFrontendProviderState: clearFrontendProviderState,
			sourceMemoInfo: sourceMemoInfo,
			frontendDescriptorsInfo: frontendDescriptorsInfo
		};
	}

	// The calls of the source memo by this runtime, by kind; its entries are those of the engine (bridge.sourceMemo)
	// when it keeps them for all its runtimes
	function sourceMemoInfo() {
		var info = { name: "sourceMemo", shared: sourceMemoBridge, kinds: normalizeTree(runtimeState.sourceMemoStats) };
		if (!sourceMemoBridge) info.local = cacheUtils().summary("sourceMemo", runtimeState.caches.sourceMemo);
		return info;
	}

	function clearRuntimeCaches(localOnly) {
		if (sharedRuntime) {
			FlowEngineBridge.invalidateDataCaches();
			return { ok: true, invalidated: true };
		}
		// Pool refresh/disposal clears the runtime, not the shared generation's dependencies, and keeps the caches
		// keyed by the content of what they read (runtime-cache-service.js). Explicit Studio/MCP clears must also
		// reject in-flight results and clear them all.
		if (localOnly !== true) {
			if (typeof FlowEngineBridge.clearSharedMetadata === "function") FlowEngineBridge.clearSharedMetadata();
			generatedSchemaEpoch().incrementAndGet();
			sharedServerJavaMap("flow.engine.generatedSchemaDependencies.v1", localGeneratedDependencies).clear();
		}
		var result = runtimeCacheService().clear(runtimeCacheEnv(), { refresh: localOnly === true });
		runtimeState.blockArtifactCompilerFingerprint = null;
		runtimeState.flowPlanCompilerFingerprint = null;
		runtimeState.sourceMemoFingerprint = null;
		return result;
	}

	function invalidateBlockCatalogCaches() {
		cacheUtils().clearMap(runtimeState.caches.blocks);
		cacheUtils().clearMap(runtimeState.caches.blockCatalogHeads);
		cacheUtils().clearBoundedMap(runtimeState.caches.flowPlans);
		clearRunPlanHeads();
	}

	function runPlanHeadService() {
		if (!runPlanHeadServiceModule) {
			runPlanHeadServiceModule = loadEngineModule("run-plan-head-service.js");
		}
		return runPlanHeadServiceModule;
	}

	function runPlanHeadEnv() {
		if (runPlanHeadEnvInstance) {
			return runPlanHeadEnvInstance;
		}
		runPlanHeadEnvInstance = {
			cache: runtimeState.caches.runPlanHeads,
			projectDir: projectDir,
			sourceDraftsFingerprint: sourceDraftsFingerprint,
			currentTimeMillis: function () { return new Date().getTime(); },
			probeIntervalMs: 60000,
			writeRuntimeBoundedCache: writeRuntimeBoundedMapCache,
			clearRuntimeBoundedCache: function (cache) { cacheUtils().clearBoundedMap(cache); }
		};
		return runPlanHeadEnvInstance;
	}

	function readRunPlanHead(request) {
		return runPlanHeadService().read(request, runPlanHeadEnv());
	}

	function writeRunPlanHead(request, blocks, plan) {
		return runPlanHeadService().write(request, blocks, plan, runPlanHeadEnv());
	}

	function clearRunPlanHeads() {
		runPlanHeadService().clear(runPlanHeadEnv());
	}

	function cacheInfoRequest() {
		return runtimeCacheService().info(runtimeCacheEnv());
	}

	function fileFingerprint(file) {
		if (file && sharedModuleBridge) {
			var shared = FlowEngineBridge.serverFileFingerprint(file);
			if (shared !== null) return String(shared);
		}
		return fingerprintUtils().fileFingerprint(file, fingerprintEnv());
	}

	// The read-only calls (a tree, a palette, a property editor, a menu) compute the fingerprint of a directory once:
	// nothing they read changes during the call, and a refresh walks the same catalogs several times (a remote call
	// per entry on a network file system). Per thread, as a background build shares the scope; the calls that write
	// (mutations, actions) always walk.
	var MEMOIZED_FINGERPRINT_OPERATIONS = {
		flowCodeCheck: true,
		outputSchema: true,
		analyze: true,
		describeTree: true,
		authoringTree: true,
		authoringPalette: true,
		authoringWarmupPlan: true,
		propertyEditor: true,
		contextMenu: true,
		catalog: true
	};
	var callFingerprints = new Packages.java.lang.ThreadLocal();

	// A read-only computation reached from another call (a flow run of the MCP builds a tree or a palette) memoizes
	// as a read-only call does.
	function withReadOnlyMemo(callback) {
		if (callFingerprints.get()) {
			return callback();
		}
		callFingerprints.set(new JavaHashMap());
		try {
			return callback();
		} finally {
			callFingerprints.set(null);
		}
	}

	function directoryFingerprint(dir) {
		var memo = dir ? callFingerprints.get() : null;
		if (!memo) {
			return fingerprintUtils().directoryFingerprint(dir, fingerprintEnv());
		}
		var key = String(dir.getAbsolutePath());
		var known = memo.get(key);
		if (known != null) {
			return String(known);
		}
		var computed = fingerprintUtils().directoryFingerprint(dir, fingerprintEnv());
		memo.put(key, computed);
		return computed;
	}

	function engineResourceFile(name) {
		return new File(engineDir(), "resources/" + name);
	}

	function engineModuleFile(name) {
		return new File(engineDir(), "modules/" + name);
	}

	function flowPlanCompilerFingerprint() {
		if (runtimeState.flowPlanCompilerFingerprint !== null) {
			return runtimeState.flowPlanCompilerFingerprint;
		}
		runtimeState.flowPlanCompilerFingerprint = [
			"flow-execution-snapshot-service.js",
			"flow-runtime-service.js",
			"destination-contract.js",
			"schema-contract.js",
			"typed-scope-contract.js",
			"scope-path-utils.js",
			"template-syntax.js",
			"flow-script-parser-service.js",
			"flow-repository-service.js",
			"flow-source-service.js"
		].map(function (name) { return fileFingerprint(engineModuleFile(name)); }).concat([fileFingerprint(new File(engineDir(), "Engine.js")),
			// FlowScript v3 is read by the Java reader of libs/build, fingerprinted with the other classes there
			fileFingerprint(new File(engineDir().getAbsoluteFile().getParentFile(), "libs/build/src.sha256"))]).join("\n");
		return runtimeState.flowPlanCompilerFingerprint;
	}

	function blockArtifactCompilerFingerprint() {
		if (runtimeState.blockArtifactCompilerFingerprint !== null) {
			return runtimeState.blockArtifactCompilerFingerprint;
		}
		runtimeState.blockArtifactCompilerFingerprint = [
			"block-code-compiler-service.js",
			"block-file-loader-service.js",
			"block-policy-service.js",
			"template-syntax.js",
			"flow-script-parser-service.js",
			"graph-block-runtime-service.js"
		].map(function (name) { return fileFingerprint(engineModuleFile(name)); }).concat([fileFingerprint(new File(engineDir(), "Engine.js"))]).join("\n");
		return runtimeState.blockArtifactCompilerFingerprint;
	}

	function loadEngineModule(name) {
		if (sharedRuntime && name === "icon-service.js") {
			// Process handles / raster availability are authoring state, never part
			// of a published execution revision.
			var modules = executionState().modules || (executionState().modules = {});
			if (!modules[name]) {
				var file = engineModuleFile(name);
				modules[name] = Object.freeze(evalCompiledSource(readSourceFile(file), canonicalPath(file), fileFingerprint(file)));
			}
			return modules[name];
		}
		if (sharedRuntime) return sharedRuntime.prepare("module:" + name, function () {
			return Object.freeze(loadEngineModuleUnshared(name));
		});
		return loadEngineModuleUnshared(name);
	}

	function loadEngineModuleUnshared(name) {
		// A read-only operation sees one version of each module. Checking the same
		// file for every schema/path helper dominated otherwise warm analyses.
		var memo = callFingerprints.get();
		var memoKey = "\u0000module:" + name;
		var known = memo ? memo.get(memoKey) : null;
		if (known != null) return known;
		var file = engineModuleFile(name);
		if (!file.isFile()) {
			raise("MISSING_ENGINE_MODULE", "Flow engine module not found: " + file.getAbsolutePath());
		}
		var cache = runtimeState.caches.engineModules;
		// The key of a module is its absolute path, like the version of a file (fileFingerprint): outside a memoized call,
		// each access to a module canonicalized its path, a native call per path component on Windows (15 of the 26
		// samples of a runtime creation on pulse, after the file versions).
		var key = String(file.getAbsolutePath());
		var fingerprint = fileFingerprint(file);
		var cached = readRuntimeMapCache(cache, key, fingerprint);
		if (cached) {
			if (memo) memo.put(memoKey, cached);
			return cached;
		}
		var source = readSourceFile(file);
		var module = evalCompiledSource(source, key, fingerprint);
		if (!module || typeof module !== "object") {
			raise("INVALID_ENGINE_MODULE", "Invalid Flow engine module: " + file.getAbsolutePath(),
				null, "A Flow engine module must evaluate to an object.");
		}
		module.__flowFile = String(file.getAbsolutePath());
		var loaded = writeRuntimeMapCache(cache, key, fingerprint, module, "Flow engine modules");
		if (memo) memo.put(memoKey, loaded);
		return loaded;
	}

	function schemaUtils() {
		return loadEngineModule("schema-utils.js");
	}
	function schemaContract() { return loadEngineModule("schema-contract.js"); }

	function schemaUtilsEnv() {
		return {
			normalizeTree: normalizeTree,
			objectPathParts: objectPathParts,
			jsValue: jsValue,
			isHostObject: function (value) { return runtimeHandleUtils().isHostObject(value); },
			isRuntimeHandle: isRuntimeHandle,
			runtimeHandleType: runtimeHandleType
		};
	}

	function expressionUtils() {
		if (!expressionUtilsModule) {
			expressionUtilsModule = loadEngineModule("expression-utils.js");
		}
		return expressionUtilsModule;
	}

	function expressionUtilsEnv() {
		return {
			templateSyntax: templateSyntax(),
			raise: raise,
			normalizeTree: normalizeTree,
			isScopePath: isScopePath,
			isRuntimeHandle: isRuntimeHandle,
			runtimeHandleSummary: runtimeHandleSummary,
			cacheUtils: cacheUtils(),
			expressionTokenCache: runtimeState.caches.expressionTokens,
			expressionProgramCache: runtimeState.caches.expressionPrograms,
			sanitizeRuntimeValue: sanitizeRuntimeValue,
			jsValue: runtimeJsValue
		};
	}

	function runtimeJsValue(value) {
		return runtimeHandleUtils().jsValue(value, runtimeHandleEnv());
	}

	function runtimeHandleUtils() {
		if (!runtimeHandleUtilsModule) {
			runtimeHandleUtilsModule = loadEngineModule("runtime-handle-utils.js");
		}
		return runtimeHandleUtilsModule;
	}

	function runtimeHandleEnv() {
		return {
			raise: raise,
			NativeJavaObject: NativeJavaObject,
			JsonData: JsonData,
			JavaObject: JavaObject,
			JavaString: JavaString,
			JavaBoolean: JavaBoolean,
			JavaNumber: JavaNumber
		};
	}

	function namingUtils() {
		return loadEngineModule("naming-utils.js");
	}

	function namingEnv() {
		return {
			File: File,
			canonicalPath: canonicalPath,
			raise: raise
		};
	}

	function resourcePath(baseDir, path) {
		return namingUtils().resourcePath(baseDir, path, namingEnv());
	}

	function blockFileName(name) {
		return namingUtils().blockFileName(name, namingEnv());
	}

	function blockCodeDescriptorFileName(name) {
		return namingUtils().blockCodeDescriptorFileName(name, namingEnv());
	}

	function blockFlowFileName(name) {
		return namingUtils().blockFlowFileName(name, namingEnv());
	}

	function blockHooksFileName(name) {
		return namingUtils().blockHooksFileName(name, namingEnv());
	}

	function typeDescriptorFileName(name) {
		return namingUtils().typeDescriptorFileName(name, namingEnv());
	}

	function flowFileName(name) {
		return namingUtils().flowFileName(name, namingEnv());
	}

	function flowCodeFileName(name) {
		return namingUtils().flowCodeFileName(name, namingEnv());
	}

	function flowCodeFileFromYamlFile(file, name) {
		return namingUtils().flowCodeFileFromYamlFile(file, name, namingEnv());
	}

	function fragmentFileName(name) {
		return namingUtils().fragmentFileName(name, namingEnv());
	}

	function safeFilePart(value) {
		return namingUtils().safeFilePart(value);
	}

	function safeIdentifier(value) {
		return namingUtils().safeIdentifier(value);
	}

	function blockIdParts(name) {
		return namingUtils().blockIdParts(name);
	}

	function blockLocalName(name) {
		return namingUtils().blockLocalName(name);
	}

	function blockNamespace(name) {
		return namingUtils().blockNamespace(name);
	}

	function flowNameFor(request, definition) {
		return namingUtils().flowNameFor(request, definition);
	}

	function schemaStoreService() {
		return loadEngineModule("schema-store-service.js");
	}

	function schemaStoreEnv() {
		return {
			invalidateGeneratedSchemaDependencies: function () { generatedSchemaEpoch().incrementAndGet(); },
			summarizeSchema: function (schema) { return schemaUtils().summary(schema, schemaUtilsEnv()); },
			File: File,
			FileUtils: FileUtils,
			safeFilePart: safeFilePart,
			nodePath: nodePath,
			blockName: blockName,
			projectSchemasDir: projectSchemasDir,
			flowNameFor: flowNameFor,
			inferSchema: inferSchema,
			inferSampleSchema: function (value) { return schemaUtils().inferSample(value, schemaUtilsEnv()); },
			completeSchema: function (known, seen) { return schemaUtils().complete(known, seen); },
			normalizeTree: normalizeTree,
			schemaSimpleType: schemaSimpleType,
			schemaPaths: schemaPaths,
			schemaArrayPaths: schemaArrayPaths,
			schemaLeafEntries: schemaLeafEntries,
			currentProjectName: currentProjectName,
			loadBlocks: loadBlocks,
			parseSource: parseSource,
			sourceForFlowRequest: sourceForFlowRequest,
			raise: raise
		};
	}

	function schemaNodeKey(node, outPath) {
		return schemaStoreService().schemaNodeKey(node, outPath, schemaStoreEnv());
	}

	function outputSchemaFile(request, definition, node, property, outPath) {
		return schemaStoreService().outputSchemaFile(request, definition, node, property, outPath, schemaStoreEnv());
	}

	function resultSchemaFile(request, definition) {
		return schemaStoreService().resultSchemaFile(request, definition, schemaStoreEnv());
	}

	function readOutputSchema(request, definition, node, property, outPath) {
		return schemaStoreService().readOutputSchema(request, definition, node, property, outPath, schemaStoreEnv());
	}

	function readResultSchema(request, definition) {
		return schemaStoreService().readResultSchema(request, definition, schemaStoreEnv());
	}

	function learnOutputSchema(request, definition, node, property, outPath, value) {
		return schemaStoreService().learnOutputSchema(request, definition, node, property, outPath, value, schemaStoreEnv());
	}

	function writeOutputSchema(request, definition, node, property, outPath, schema) {
		return schemaStoreService().writeOutputSchema(request, definition, node, property, outPath, schema, schemaStoreEnv());
	}

	function deleteOutputSchema(request, definition, node, property, outPath) {
		return schemaStoreService().deleteOutputSchema(request, definition, node, property, outPath, schemaStoreEnv());
	}

	function clearConvertigoSchemaCache(request) {
		return schemaStoreService().clearConvertigoSchemaCache(request, schemaStoreEnv());
	}

	function declaredOutputSchema(definition) {
		return schemaStoreService().declaredOutputSchema(definition, schemaStoreEnv());
	}

	function declaredPropertyOutputSchema(catalog, property) {
		return schemaStoreService().declaredPropertyOutputSchema(catalog, property, schemaStoreEnv());
	}

	function schemaSummary(schema) {
		return schemaStoreService().summary(schema, schemaStoreEnv());
	}

	function learnResultSchema(request, definition, value) {
		return schemaStoreService().learnResultSchema(request, definition, value, schemaStoreEnv());
	}

	function resetSchemaRequest(request) {
		return schemaStoreService().reset(request, schemaStoreEnv());
	}

	function normalizeResourcePath(path) {
		return loadEngineModule("resource-utils.js").normalizePath(path, { raise: raise });
	}

	function resourceExtension(path) {
		return loadEngineModule("resource-utils.js").extension(path);
	}

	function isAllowedResourcePath(path) {
		return loadEngineModule("resource-utils.js").isAllowedPath(path, sourcePaths());
	}

	function resourceKind(path) {
		return loadEngineModule("resource-utils.js").kind(path, sourcePaths());
	}

	function resourceName(path) {
		return loadEngineModule("resource-utils.js").name(path);
	}

	function resourceMimeType(path) {
		return loadEngineModule("resource-utils.js").mimeType(path);
	}

	function resourceUri(path) {
		return loadEngineModule("resource-utils.js").uri(path, sourcePaths());
	}

	function firstMarkdownHeading(content, fallback) {
		return loadEngineModule("resource-utils.js").firstMarkdownHeading(content, fallback);
	}

	function firstMarkdownParagraph(content) {
		return loadEngineModule("resource-utils.js").firstMarkdownParagraph(content);
	}

	function blockIdFromResourcePath(path) {
		return loadEngineModule("resource-utils.js").blockIdFromPath(path, sourcePaths());
	}

	function projectBlockCodeFileForResource(path) {
		return projectBlocksDir() ? new File(projectBlocksDir(), blockCodeDescriptorFileName(blockIdFromResourcePath(path))) : null;
	}

	function resourceService() {
		return loadEngineModule("resource-service.js");
	}

	function responseBudget(request, options) {
		return loadEngineModule("response-budget-service.js").create(request, options, {
			nowMillis: function () { return JavaSystem.currentTimeMillis(); },
			utf8Length: function (text) { return new JavaString(String(text || "")).getBytes("UTF-8").length; },
			base64UrlEncode: function (text) {
				return String(Base64.getUrlEncoder().withoutPadding().encodeToString(
					new JavaString(String(text || "")).getBytes("UTF-8")));
			},
			base64UrlDecode: function (text) {
				return String(new JavaString(Base64.getUrlDecoder().decode(String(text || "")), "UTF-8"));
			},
			raise: raise
		});
	}

	// The Convertigo workspace (Engine.USER_WORKSPACE_PATH), __flowWorkspaceDir in standalone tests; null without one.
	function workspaceDir() {
		if (typeof __flowWorkspaceDir !== "undefined" && String(__flowWorkspaceDir).trim() !== "") {
			return new File(String(__flowWorkspaceDir));
		}
		var workspace = EngineClass.USER_WORKSPACE_PATH;
		return typeof workspace === "string" || workspace instanceof JavaString ? new File(String(workspace)) : null;
	}

	// The folder of the projects (Engine.PROJECTS_PATH: the workspace of the Studio, <workspace>/projects on a server),
	// __flowProjectsDir in standalone tests; null without one.
	function projectsDir() {
		if (typeof __flowProjectsDir !== "undefined" && String(__flowProjectsDir).trim() !== "") {
			return new File(String(__flowProjectsDir));
		}
		var projects = EngineClass.PROJECTS_PATH;
		return (typeof projects === "string" || projects instanceof JavaString) && String(projects).trim() !== "" ? new File(String(projects)) : null;
	}

	// Definition-only SQL validation, against the proposed config before any write or network operation.
	function validateProjectResourceConfig(document, path, content) {
		var config = document.config || {};
		if (!config.sql) return;
		var blocks = loadBlocks();
		if (!blocks["sql.configCheck"] || !blocks["sql.jdbcCommands"]) {
			return {sql: {checked: false}, warnings: [{code: "PROJECT_CONFIG_VALIDATOR_MISSING", path: path, property: "config.sql",
				message: "SQL definitions were not checked: lib_flow_sql is not referenced by this project.",
				hint: "Add the lib_flow_sql reference and validate engine.yaml again before running SQL blocks."}]};
		}
		var ctx = {
			props: function (node) { return node; }, expr: function (value) { return value; }, template: function (value) { return value; },
			canContinue: function () { return true; },
			read: function (key) {
				if (key === "request.projectDir") return String(projectDir());
				return String(key).split(".").reduce(function (value, part) { return value && value[part]; }, {config: config});
			},
			throwFlow: function (error) { throwFlowError(error); },
			callBlock: function (name, properties) {
				if (name !== "sql.jdbcCommands" || !properties.request || properties.request.operation !== "checkConfig")
					raise("PROJECT_CONFIG_VALIDATOR_UNSAFE", "Configuration validation may only check SQL definitions.");
				return blocks[name].run(ctx, properties);
			}
		};
		var report = blocks["sql.configCheck"].run(ctx, {live: false, onError: "return"});
		var details = {path:path,errors:report.errors,warnings:report.warnings};
		if (!report.ok && typeof content === "string") {
			var replacements = report.errors.map(function (entry) {
				return entry.details && entry.details.replacement;
			}).filter(function (replacement) {
				return replacement && /^config\.sql\.initializers\.[A-Za-z_][A-Za-z0-9_]*\.(schemaFile|dataFile)$/.test(replacement.path)
					&& typeof replacement.previous === "string" && /^\.\/+_flow\/resources\/sql\/[A-Za-z0-9_./-]+\.json$/.test(replacement.previous)
					&& replacement.value === replacement.previous.replace(/^\.\/+/, "");
			});
			if (replacements.length) {
				var edits = loadEngineModule("yaml-source-edit.js").scalarValueEdits(content, replacements,
					{parseYamlSource:parseYamlSource,normalizeTree:normalizeTree});
				if (edits.length) details.proposedPatch = {path:path,appliesTo:"submittedContent",requiresChoice:false,
					edits:edits,replacements:replacements,
					next:"Apply these exact scalar edits to the submitted content, then resend flow-resource-patch with the same baseHash. Nothing was written; other listed errors still require correction."};
			}
		}

		if (!report.ok) throwFlowError({code: "SQL_CONFIG_INVALID", status: 400,
			message: path + ": " + report.errors.length + " SQL definition error(s): " +
				report.errors.map(function (entry) { return entry.path + ": " + entry.message; }).join(" | "),
			details: details,
			hint: "Correct all listed config.sql properties, then patch engine.yaml again. Nothing written."});
		return {sql: {checked: true, report: report}, warnings: report.warnings};
	}

	function validateProjectDataResource(path, text) {
		if (!/^_flow\/resources\/sql\/.*\.json$/.test(path)) return;
		var config = loadProjectEngineDefinition().config || {}, initializers = config.sql && config.sql.initializers || {};
		var owners = Object.keys(initializers).filter(function(name) { return initializers[name].schemaFile === path; });
		if (!owners.length && !/(?:^|\/)schema\.json$/.test(path)) return;
		var blocks = loadBlocks();
		if (!blocks["sql.jdbcCommands"]) return {warnings: [{code: "SQL_SCHEMA_VALIDATOR_MISSING", path: path,
			message: "Reference lib_flow_sql to validate this portable SQL schema before initialization."}]};
		var document;
		try { document = JSON.parse(String(text)); }
		catch (error) { raise("SQL_SCHEMA_JSON_INVALID", path + ": invalid JSON: " + error.message, null, "Correct the JSON syntax, then patch again. Nothing written."); }
		var ctx = {props: function(node) {return node;}, expr: function(value) {return value;}, template: function(value) {return value;}, canContinue: function() {return true;}, httpResponse: function() {return null;}, callBlock: function(name, args) {
			if (name === "sql.errorOutput" && blocks[name]) return blocks[name].run(ctx, args);
			throw new Error("Unexpected schema validator block: " + name);
		}, read: function(key) {
			return key === "request.projectDir" ? String(projectDir()) : undefined;
		}, throwFlow: function(error) {throwFlowError(error);}};
		try {
			var connection = owners.length && config.sql.connections && config.sql.connections[initializers[owners[0]].connection];
			return {sqlSchema: blocks["sql.jdbcCommands"].run(ctx, {request: {operation: "checkSchema", document: document, path: path, dialect: connection && connection.dialect || "hsqldb"}})};
		} catch (error) {
			var property = /Unknown schema property:\s*([A-Za-z_][\w]*)/.exec(String(error.message)), line = 0;
			if (property) {var at = String(text).indexOf('"' + property[1] + '"'); if (at >= 0) line = String(text).slice(0, at).split("\n").length;}
			throwFlowError({code: error.code || "SQL_SCHEMA_DEFINITION_INVALID", status: 400,
				message: path + (line ? " at line " + line : "") + ": " + error.message,
				details: {path: path, line: line, property: property ? property[1] : "schema", initializers: owners},
				hint: "Correct the schema definition. Declare foreign keys in tables[].foreignKeys, with columns and references. Nothing written; no SQL connection was opened."});
		}
	}

	// Replaces a file by a temporary file written beside it, in one step. File.renameTo never replaces a file on Windows,
	// and a copy over a file another process keeps open (Vite watching the generated application) failed there with
	// FileAlreadyExistsException: a move that replaces, retried a few times while such a process holds the file.
	function replaceFile(temporary, file) {
		for (var attempt = 1; ; attempt++) {
			try {
				ResourceFiles.move(temporary.toPath(), file.toPath(), ResourceCopyOption.REPLACE_EXISTING, ResourceCopyOption.ATOMIC_MOVE);
				return;
			} catch (e) {
				if (attempt >= 5) {
					throw e;
				}
				Packages.java.lang.Thread.sleep(100 * attempt);
			}
		}
	}

	function atomicWriteResource(file, content) {
		var target = file.toPath();
		var temporary = ResourceFiles.createTempFile(target.getParent(), ".flow-resource-", ".tmp");
		try {
			FileUtils.writeStringToFile(temporary.toFile(), content, "UTF-8");
			ResourceFiles.move(temporary, target, ResourceCopyOption.ATOMIC_MOVE, ResourceCopyOption.REPLACE_EXISTING);
		} finally {
			ResourceFiles.deleteIfExists(temporary);
		}
	}

	function resourceServiceEnv() {
		return {
			sources: sourceView(currentActiveRequest()),
			sourcePaths: sourcePaths(),
			File: File,
			Arrays: Arrays,
			FileUtils: FileUtils,
			atomicWriteResource: atomicWriteResource,
			raise: raise,
			projectDir: projectDir,
			workspaceDir: workspaceDir,
			projectsDir: projectsDir,
			canonicalPath: canonicalPath,
			normalizeResourcePath: normalizeResourcePath,
			isAllowedResourcePath: isAllowedResourcePath,
			resourceKind: resourceKind,
			resourceName: resourceName,
			resourceMimeType: resourceMimeType,
			resourceUri: resourceUri,
			firstMarkdownHeading: firstMarkdownHeading,
			firstMarkdownParagraph: firstMarkdownParagraph,
			globPatterns: globPatterns,
			globMatches: globMatches,
			intOption: intOption,
			searchNeedle: searchNeedle,
			searchMatches: searchMatches,
			searchSnippet: searchSnippet,
			sha256Hex: sha256Hex,
			responseBudget: responseBudget,
			applyUnifiedPatchText: applyUnifiedPatchText,
			applyRequestPatch: applyRequestPatch,
			projectBlockCodeFileForResource: projectBlockCodeFileForResource,
			blockCodeDescriptorFileName: blockCodeDescriptorFileName,
			blockIdFromResourcePath: blockIdFromResourcePath,
			evalCompiledSource: evalCompiledSource,
			validateBlockImplementationSource: validateBlockImplementationSource,
			validateBlockFlowImplementationSource: validateBlockFlowImplementationSource,
			validateBlockHooksSource: validateBlockHooksSource,
			validateGraphBlockSource: validateGraphBlockSource,
			compileProjectBlockCode: compileProjectBlockCode,
			loadBlocks: loadBlocks,
			parseYamlSource: parseYamlSource,
			validateTypeDescriptorSource: validateTypeDescriptorSource,
			validateProjectConfig: validateProjectResourceConfig,
			validateDataResource: validateProjectDataResource
		};
	}

	function resourceRelativePath(base, file) {
		if (!base || !file) {
			return "";
		}
		var basePath = base.toPath().toAbsolutePath().normalize();
		var filePath = file.toPath().toAbsolutePath().normalize();
		if (!filePath.startsWith(basePath) || filePath.equals(basePath)) {
			return "";
		}
		return String(basePath.relativize(filePath)).replace(/\\/g, "/");
	}

	function projectResourceFile(path, mustExist) {
		return resourceService().projectResourceFile(path, mustExist, resourceServiceEnv());
	}

	function projectResourceEntries() {
		return resourceService().projectResourceEntries(resourceServiceEnv());
	}

	function projectResourceEntryForUri(uri) {
		return resourceService().projectResourceEntryForUri(uri, resourceServiceEnv());
	}

	function resourceSummary(entry, content) {
		return resourceService().resourceSummary(entry, content, resourceServiceEnv());
	}

	function resourceListSummary(entry, includeHash) {
		return resourceService().resourceListSummary(entry, includeHash, resourceServiceEnv());
	}

	function globPatterns(value, fallback) {
		return loadEngineModule("resource-utils.js").globPatterns(value, fallback);
	}

	function globMatches(path, patterns) {
		return loadEngineModule("resource-utils.js").globMatches(path, patterns);
	}

	function resourceListRequest(request) {
		return resourceService().list(request, resourceServiceEnv());
	}

	function resourceSearchRequest(request) {
		return resourceService().search(request, resourceServiceEnv());
	}

	function resourceGetRequest(request) {
		return resourceService().get(request, resourceServiceEnv());
	}

	function applyUnifiedPatchText(content, patch) {
		return loadEngineModule("patch-utils.js").applyUnifiedPatchText(content, patch, { raise: raise });
	}

	// The change of a patch request: exact text edits ([{ oldText, newText }]) or a unified patch (codepatch, patch).
	function applyRequestPatch(content, request) {
		return loadEngineModule("patch-utils.js").applyRequestPatch(content, request);
	}

	function validateResourceContent(path, content) {
		return resourceService().validateResourceContent(path, content, resourceServiceEnv());
	}

	function resourcePatchRequest(request) {
		return projectConfigWritten(resourceService().patch(request, resourceServiceEnv()));
	}

	function resourceDeleteRequest(request) {
		return projectConfigWritten(resourceService().remove(request, resourceServiceEnv()));
	}

	// engine.yaml written or deleted by the engine (flow-resource-patch): Convertigo did not write it, so it is told, as
	// for the blocks (projectBlockWritten). The runtimes of the project and of the projects using it then read the new
	// configuration at their next call, instead of the one parsed under the stamp the server kept for the file (up to a
	// minute), until a cache clear.
	function projectConfigWritten(result) {
		if (result && result.ok !== false && result.dryRun !== true && String(result.path) === sourcePaths().path("engine.yaml")
			&& serverConfigurationReady()) {
			notifySourceMutation({ projectDir: String(projectDir() || ""), path: String(new File(projectDir(), result.path).getAbsolutePath()) });
		}
		return result;
	}

	// Outside a started Convertigo (a library test in a plain Rhino shell), the server bridge cannot be loaded: its
	// classes fail in their static initialization with an Error that a script cannot catch. Nothing to tell then.
	function serverConfigurationReady() {
		try {
			var EnginePropertiesManager = Packages.com.twinsoft.convertigo.engine.EnginePropertiesManager;
			EnginePropertiesManager.getProperty(EnginePropertiesManager.PropertyName.APPLICATION_SERVER_CONVERTIGO_URL);
			return true;
		} catch (notStarted) {
			return false;
		}
	}

	function notifySourceMutation(request) {
		request = request || {};
		var Bridge = Packages.com.twinsoft.convertigo.engine.flow.FlowEngineBridge;
		var notified = false;
		try {
			if (typeof Bridge.notifySourceMutationWithReveal === "function") {
				Bridge.notifySourceMutationWithReveal(
					String(request.projectDir || ""),
					String(request.path || request.sourcePath || ""),
					request.reveal === true || String(request.reveal || "").toLowerCase() === "true"
				);
				notified = true;
			} else if (typeof Bridge.notifySourceMutation === "function") {
				try {
					Bridge.notifySourceMutation(
						String(request.projectDir || ""),
						String(request.path || request.sourcePath || ""),
						request.reveal === true || String(request.reveal || "").toLowerCase() === "true"
					);
				} catch (_legacySourceMutationBridge) {
					Bridge.notifySourceMutation(
						String(request.projectDir || ""),
						String(request.path || request.sourcePath || "")
					);
				}
				notified = true;
			}
		} catch (ignored) {
			// Older runtimes still accept the source write; Studio refresh becomes available after rebuild.
		}
		return {
			ok: true,
			notified: notified,
			projectDir: String(request.projectDir || ""),
			sourcePath: String(request.path || request.sourcePath || "")
		};
	}

	function authoringPrimitiveService() {
		return loadEngineModule("authoring-primitive-service.js");
	}

	function configMutateRequest(request, convertigoContext) {
		return authoringPrimitiveService().configMutate(request, convertigoContext, authoringPrimitiveEnv());
	}

	function schemaAdoptRequest(request, convertigoContext) {
		return authoringPrimitiveService().schemaAdopt(request, convertigoContext, authoringPrimitiveEnv());
	}

	function requestPrincipalRequest(convertigoContext) {
		return authoringPrimitiveService().classify(convertigoContext, authoringPrimitiveEnv());
	}

	function authoringPrimitiveEnv() {
		var convertigo = Packages.com.twinsoft.convertigo.engine;
		function caches(flowEngine) {
			try {
				convertigo.flow.FlowEngineBridge.invalidateDataCaches();
				convertigo.flow.FlowStudioSupport.clearCatalogCache(flowEngine);
			} catch (standalone) {}
		}
		return {
			raise: raise,
			log: function (message) {
				try { convertigo.Engine.logEngine.info(String(message)); } catch (standalone) {}
			},
			studioMode: function () {
				try { return convertigo.Engine.isStudioMode() === true; } catch (standalone) { return false; }
			},
			isInternalRequest: function (request) {
				return request instanceof convertigo.requesters.InternalHttpServletRequest;
			},
			// A FullSync listener wraps the request of the client that wrote the document: its headers, attributes and
			// servlet context are copied. The internal request of a job, of the project start or of a requester without
			// caller has none of them. Unreadable: taken for a client.
			internalOnBehalfOfClient: function (request) {
				try {
					var names = request.getHeaderNames();
					return (names !== null && names !== undefined && names.hasMoreElements()) || request.getServletContext() !== null;
				} catch (unreadable) {
					return true;
				}
			},
			isWebAdmin: function (session) {
				return convertigo.Engine.authenticatedSessionManager.hasRole(session,
					convertigo.AuthenticatedSessionManager.Role.WEB_ADMIN) === true;
			},
			xsrfToken: function (session) {
				var token = convertigo.enums.SessionAttribute.xsrfToken.get(session);
				return token === null || token === undefined ? "" : String(token);
			},
			sessionUser: function (session) {
				var user = convertigo.enums.SessionAttribute.authenticatedUser.string(session);
				return user === null || user === undefined ? "" : String(user);
			},
			projectFlowEngine: function (name) {
				var app = convertigo.Engine.theApp;
				var project = app && app.databaseObjectsManager ? app.databaseObjectsManager.getOriginalProjectByName(String(name), false) : null;
				return project ? project.getFlowEngine() : null;
			},
			sha256Hex: sha256Hex,
			parseYamlSource: parseYamlSource,
			applyEngineMutation: function (source, mutation) {
				var applied = applyMutationRequest({ target: "engine", engineSource: source, mutations: [mutation], includeTree: false }, loadBlocks());
				return { source: String(applied.source), sourceEdit: applied.sourceEdit };
			},
			projectFlow: function (projectName, name) {
				var app = convertigo.Engine.theApp;
				var project = app && app.databaseObjectsManager ? app.databaseObjectsManager.getOriginalProjectByName(String(projectName), false) : null;
				if (!project) return null;
				try {
					var sequence = project.getSequenceByName(String(name));
					return sequence instanceof Packages.com.twinsoft.convertigo.beans.flow.Flow ? sequence : null;
				} catch (unknown) {
					return null;
				}
			},
			// the metadata of a FlowScript source (_flow), or the definition of a YAML one
			flowDefinition: function (source) {
				var text = String(source);
				return isFlowScriptSource(text) ? { flow: parseFlowScriptTopLevelObjectFromCode(text, "flow") || {} } : parseSource(text);
			},
			applyFlowMutation: function (source, name, mutation) {
				return String(applyMutationRequest({ target: "flow", flowSource: source, name: name, flowName: name, mutations: [mutation], includeTree: false }, loadBlocks()).source);
			},
			draftFlowSource: function (flow, source, mutated, onConflict) {
				new Packages.org.mozilla.javascript.Synchronizer(function () {
					if (String(flow.getFlowSource()) !== source) onConflict();
					flow.setFlowSource(mutated);
				}, flow)();
				caches(flow.getProject() ? flow.getProject().getFlowEngine() : null);
			},
			// the source of this Flow alone, refused over a working copy of it
			saveFlowSource: function (flow, source, mutated, onConflict) {
				new Packages.org.mozilla.javascript.Synchronizer(function () {
					if (flow.isFlowSourceDirty()) {
						var draftError = new Error("The Flow " + flow.getName() + " has unsaved changes: save the project, or keep this change as a draft."); draftError.code = "SCHEMA_DRAFT_EXISTS"; draftError.status = 409; throw draftError;
					}
					if (String(flow.getFlowSource()) !== source) onConflict();
					flow.setFlowSource(mutated);
					flow.saveFlowSourceFile();
				}, flow)();
				caches(flow.getProject() ? flow.getProject().getFlowEngine() : null);
			},
			// the learned schema of a node: read (schema null) or written (adopted)
			nodeSchema: function (projectName, name, node, schema) {
				var app = convertigo.Engine.theApp;
				var project = app.databaseObjectsManager.getOriginalProjectByName(String(projectName), false);
				var request = { project: String(projectName), projectDir: String(project.getDirPath()), name: String(name), flowName: String(name), nodeId: String(node) };
				return withProjectDir(request.projectDir, function () {
					if (schema === null) {
						var read = nodeOutputSchemaRequest(Object.assign({ action: "read", source: "learned" }, request), loadBlocks());
						return { schema: read.source === "learned" ? read.schema : null, file: "" };
					}
					var adopted = nodeOutputSchemaRequest(Object.assign({ action: "adopt", schema: schema }, request), loadBlocks());
					return { schema: adopted.schema, file: adopted.written && adopted.written.file || "" };
				});
			},
			// the working copy, published by the Save of the project
			draftEngineSource: function (flowEngine, source, mutated, onConflict) {
				new Packages.org.mozilla.javascript.Synchronizer(function () {
					if (String(flowEngine.getEngineSource()) !== source) onConflict();
					flowEngine.setEngineSource(mutated);
				}, flowEngine)();
				caches(flowEngine);
			},
			// engine.yaml alone, never the other working copies, refused over a working copy of engine.yaml itself
			saveEngineSource: function (flowEngine, name, source, mutated, onConflict) {
				new Packages.org.mozilla.javascript.Synchronizer(function () {
					if (flowEngine.isEngineSourceDirty()) {
						var draftError = new Error("engine.yaml of " + name + " has unsaved changes: save the project, or keep this change as a draft."); draftError.code = "CONFIG_DRAFT_EXISTS"; draftError.status = 409; throw draftError;
					}
					if (String(flowEngine.getEngineSource()) !== source) onConflict();
					var file = new File(flowEngine.getProject().getDirFile(), sourcePaths().path("engine.yaml"));
					var staging = java.nio.file.Files.createTempFile(file.getParentFile().toPath(), "engine-", ".yaml");
					java.nio.file.Files.writeString(staging, mutated);
					java.nio.file.Files.move(staging, file.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING,
						java.nio.file.StandardCopyOption.ATOMIC_MOVE);
				}, flowEngine)();
				caches(flowEngine);
			}
		};
	}

	function resourceApi() {
		return {
			search: resourceSearchRequest,
			list: resourceListRequest,
			get: resourceGetRequest,
			patch: resourcePatchRequest,
			remove: resourceDeleteRequest
		};
	}

	function flowLibraryService() {
		return loadEngineModule("flow-library-service.js");
	}

	function flowLibraryServiceEnv() {
		return {
			sourcePaths: sourcePaths(),
			File: File,
			Arrays: Arrays,
			FileUtils: FileUtils,
			engineDir: engineDir,
			projectDir: projectDir,
			projectNameForRoot: projectNameForRoot,
			projectLibDir: projectLibDir,
			referenceRoots: function () { return referencedProjectRoots(sourcePaths().path("lib")); },
			engineLibDir: engineLibDir,
			canonicalPath: canonicalPath,
			fileFingerprint: fileFingerprint,
			readRuntimeMapCache: readRuntimeMapCache,
			writeRuntimeMapCache: writeRuntimeMapCache,
			evalCompiledSource: evalCompiledSource,
			safeFilePart: safeFilePart,
			raise: raise,
			cache: runtimeState.caches.libraries
		};
	}

	function flowProviderName(flowDir, fallback) {
		return flowLibraryService().providerName(flowDir, fallback, flowLibraryServiceEnv());
	}

	function flowProjectRootFromFlowDir(flowDir) {
		return flowLibraryService().projectRootFromFlowDir(flowDir, flowLibraryServiceEnv());
	}

	function loadedProjectRootForName(name) {
		try {
			if (typeof Packages === "undefined" || !name) {
				return null;
			}
			var engine = EngineClass;
			if (!engine.theApp || !engine.theApp.databaseObjectsManager) {
				return null;
			}
			var project = engine.theApp.databaseObjectsManager.getOriginalProjectByName(String(name), false);
			if (!project) {
				return null;
			}
			return new File(String(project.getDirPath()));
		} catch (e) {
			return null;
		}
	}

	function catalogLoaderService() {
		return loadEngineModule("catalog-loader-service.js");
	}

	function catalogLoaderEnv() {
		return {
			sources: sourceView(currentActiveRequest()),
			sourcePaths: sourcePaths(),
			File: File,
			Arrays: Arrays,
			FileUtils: FileUtils,
			engineDir: engineDir,
			projectDir: projectDir,
			projectBlocksDir: projectBlocksDir,
			projectTypesDir: projectTypesDir,
			resourceRelativePath: resourceRelativePath,
			resourceName: resourceName,
			canonicalPath: canonicalPath,
			directoryFingerprint: directoryFingerprint,
			sourceDraftsFingerprint: catalogSourceDraftsFingerprint,
			readRuntimeCache: readRuntimeMapCache,
			writeRuntimeCache: writeRuntimeMapCache,
			flowProviderName: flowProviderName,
			projectNameForRoot: projectNameForRoot,
			projectDescriptorSource: projectDescriptorSource,
			projectRootForName: loadedProjectRootForName,
			loadFlowScriptBlockFile: loadFlowScriptBlockFile,
			reserveFlowScriptBlockFile: reserveFlowScriptBlockFile,
			blocksDefaultsHistory: function (blocks) {
				return defaultsHistoryService().blocksDefaultsHistory(blocks, defaultsHistoryEnv());
			},
			validateTypeDescriptorSource: validateTypeDescriptorSource,
			extractFlowScriptBlockMeta: extractFlowScriptBlockMeta,
			raise: raise,
			blockCache: runtimeState.caches.blocks,
			coreBlockCache: runtimeState.caches.coreBlocks,
			blockCatalogHeadCache: runtimeState.caches.blockCatalogHeads,
			catalogTraitsFingerprint: function () { return catalogLoaderService().traitsCacheKey(catalogLoaderEnv()); },
			catalogTypesFingerprint: function () { return typesCacheKey(); },
			catalogDependencyRevisions: function () {
				if (typeof FlowEngineBridge.metadataSourceRevision !== "function") return "";
				return [projectDir()].concat(referencedProjectRoots(sourcePaths().root)).filter(function (root) { return !!root; })
					.map(function (root) { return String(root) + ":" + FlowEngineBridge.metadataSourceRevision(String(root)); }).join("\n");
			},
			sourceRevision: function (root) {
				return typeof FlowEngineBridge.metadataSourceRevision === "function"
					? String(FlowEngineBridge.metadataSourceRevision(String(root))) : "";
			},
			withBlockCatalogBuild: function (key, callback) {
				key = String(key || "");
				var candidate = new ReentrantLock();
				var existing = blockCatalogBuildLocks.putIfAbsent(key, candidate);
				var lock = existing || candidate;
				lock.lock();
				try {
					return callback();
				} finally {
					lock.unlock();
				}
			},
			currentTimeMillis: function () { return new Date().getTime(); },
			typeCache: runtimeState.caches.types
		};
	}

	function blockIdFromDescriptorFile(file, blocksDir) {
		return catalogLoaderService().blockIdFromDescriptorFile(file, blocksDir, catalogLoaderEnv());
	}

	function loadBlockDir(blocks, blocksDir, origin, provider) {
		return catalogLoaderService().loadBlockDir(blocks, blocksDir, origin, provider, catalogLoaderEnv());
	}

	function reserveBlockDir(blocks, blocksDir, origin, provider) {
		return catalogLoaderService().reserveBlockDir(blocks, blocksDir, origin, provider, catalogLoaderEnv());
	}

	function blocksCacheKey() {
		return catalogLoaderService().blocksCacheKey(catalogLoaderEnv());
	}

	function loadBlocksUncached() {
		return catalogLoaderService().loadBlocksUncached(catalogLoaderEnv());
	}

	function freezeRuntimeBlock(block) {
		flowExecutionSnapshotService().freeze(readOnlyBlockCatalog(block));
		if (block.__readOnlyCatalog) Object.freeze(block.__readOnlyCatalog);
		if (block.__graphRuntimeCatalog) flowExecutionSnapshotService().freeze(block.__graphRuntimeCatalog);
		if (block.__blockDefinition) flowExecutionSnapshotService().freeze(block.__blockDefinition);
		if (block.__graphDefinition) flowExecutionSnapshotService().freeze(block.__graphDefinition);
		if (block.__graphRhino) Object.freeze(block.__graphRhino);
		Object.freeze(Object.getPrototypeOf(block));
		return Object.freeze(block);
	}

	function sharedCatalog(raw, revisionKey) {
		var published = {};
		Object.getOwnPropertyNames(raw).forEach(function (name) {
			var original = raw[name], descriptor = Object.getOwnPropertyDescriptor(raw, name);
			if (!descriptor.enumerable || !original || typeof original.catalog !== "function") {
				if (name === "__flowDefaultsHistory") flowExecutionSnapshotService().freeze(original);
				Object.defineProperty(published, name, {value: original, enumerable: descriptor.enumerable});
				return;
			}
			if (!original.__flowScriptPlaceholder) { published[name] = freezeRuntimeBlock(original); return; }
			// Parsing contracts is safe for every catalog entry. Compiling an unused
			// composite may fail legitimately when its optional provider is absent.
			var catalog = flowExecutionSnapshotService().freeze(original.catalog());
			var block = Object.assign({}, original);
			block.catalog = function () { return normalizeTree(catalog); };
			block.implementationRuntime = function () { return original.implementationRuntime(); };
			block.materialize = function () {
				return sharedRuntime.prepare("block:" + revisionKey + ":" + name, function () {
					return freezeRuntimeBlock(materializeFlowScriptBlock(raw, name));
				});
			};
			["run", "analyze", "analyzeShallow", "displayName"].forEach(function (method) {
				block[method] = function () { var ready = block.materialize(); return ready[method].apply(ready, arguments); };
			});
			Object.defineProperty(block, "__readOnlyCatalog", {value: Object.freeze({key: blockCatalogContextKey(), value: catalog})});
			if (block.__blockDefinition) flowExecutionSnapshotService().freeze(block.__blockDefinition);
			published[name] = Object.freeze(block);
		});
		return Object.freeze(published);
	}

	function loadBlocks(allowHot) {
		if (sharedRuntime) {
			var key = String(projectDir() || "");
			return sharedRuntime.prepare("catalog:" + key, function () {
				return sharedCatalog(catalogLoaderService().loadBlocks(catalogLoaderEnv(), true), key);
			});
		}
		return catalogLoaderService().loadBlocks(catalogLoaderEnv(), allowHot === true);
	}

	// Without flows: the catalog of the project and the compiler. With flows ([{flowQName, flowName, flowSource}]): the
	// catalog and the run plan of each Flow, resolved as its first run resolves it (same request fields, same shared
	// key), so that a run finds it prepared; nothing runs. A Flow that cannot be prepared is told in its entry.
	function preloadProjectRequest(request) {
		var started = new Date().getTime();
		var blocks = loadBlocks(false);
		var compilerStarted = new Date().getTime();
		var flows = Object.prototype.toString.call(request.flows) === "[object Array]" ? request.flows
			: request.projectFlows === true ? projectFlowSources(request) : null;
		if (!flows) {
			compileFlowPlan({
				flowQName: "lib_flow_engine.__compiler_preload__",
				flowName: "__compiler_preload__",
				flowSource: "function __compiler_preload__({ result }) {\n  return result\n}\n"
			}, blocks);
		}
		// Explicit module initialization only; no Flow/block execution, input or session.
		var libraryNames = (loadProjectEngineDefinition().preload || {}).libraries || [];
		if (!Array.isArray(libraryNames) || libraryNames.length > 64) raise("FLOW_PRELOAD_LIBRARIES_INVALID", "preload.libraries is a bounded array of module names.");
		var libraries = libraryNames.map(function (name) {
			var begin = JavaSystem.nanoTime();
			try { loadFlowLibrary(String(name)); return { name: String(name), ok: true, durationMs: Number(JavaSystem.nanoTime()-begin)/1000000 }; }
			catch (e) { return { name: String(name), ok: false, error: failure("preload",e).error }; }
		});
		var definition = loadProjectEngineDefinition();
		var blockNames = (definition.preload || {}).blocks || [];
		if (!Array.isArray(blockNames) || blockNames.length > 128) raise("FLOW_PRELOAD_BLOCKS_INVALID", "preload.blocks is a bounded array of block names.");
		var blockPlans = blockNames.map(function (name) {
			name = String(name);
			if (!/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(name) || !Object.prototype.hasOwnProperty.call(blocks,name)) return {block:name,ok:false,error:{code:"UNKNOWN_BLOCK",message:"Unknown preload block."}};
			var prepared = preloadRunPlan(request, { flowQName: String(request.project || "") + ".__block_preload__." + name,
				flowName: "__block_preload__", flowSource: "function __block_preload__({input,result}){\n" + name + "({})\n}" });
			prepared.block = name; return prepared;
		});
		// The implementations of the data providers of the project: data.read and the other data blocks call them by
		// name at run time, out of reach of the plans, and their first call compiled them (seconds for sql.table).
		var providers = ((definition.config || {}).data || {}).providers || {};
		Object.keys(providers).map(function (key) { return providers[key] && providers[key].implementation; })
			.filter(function (name, index, names) { return typeof name === "string" && Object.prototype.hasOwnProperty.call(blocks, name) && names.indexOf(name) === index; })
			.forEach(function (name) {
				var begin = JavaSystem.nanoTime(), entry = { block: name, provider: true };
				try { materializeFlowScriptBlock(blocks, name); entry.ok = true; }
				catch (e) { entry.ok = false; entry.error = failure("preload", e).error; }
				entry.durationMs = Number(JavaSystem.nanoTime() - begin) / 1000000;
				blockPlans.push(entry);
			});
		var plans = flows ? flows.map(function (flow) { return preloadRunPlan(request, flow); }) : null;
		var result = {
			ok: true,
			project: String(request.project || ""),
			projectDir: String(projectDir() || ""),
			libraries: libraries,
			blockPlans: blockPlans,
			blockCount: Object.keys(blocks).length,
			durationMs: new Date().getTime() - started,
			compilerDurationMs: new Date().getTime() - compilerStarted,
			blockArtifacts: cacheUtils().summary("blockArtifacts", runtimeState.caches.blockArtifacts)
		};
		if (plans) {
			result.plans = plans;
			result.planCount = plans.filter(function (plan) { return plan.ok; }).length;
			result.failedPlanCount = plans.length - result.planCount;
		}
		return result;
	}

	// projectFlows: every Flow sidecar of the project, whatever its accessibility (public, hidden, private), read as the
	// project loads it, under the qualified name its runs use (<project>.<Flow>); only read, never run
	function projectFlowSources(request) {
		var dir = projectFlowsDir();
		var files = dir && dir.isDirectory() ? dir.listFiles() : null;
		var project = String(request.project || (projectDir() ? projectDir().getName() : ""));
		var flows = [];
		for (var i = 0; files && i < files.length; i++) {
			var name = String(files[i].getName());
			if (!files[i].isFile() || !/\.flow\.js$/.test(name)) continue;
			var flowName = name.substring(0, name.length - ".flow.js".length);
			flows.push({ flowQName: project + "." + flowName, flowName: flowName,
				flowSource: String(FileUtils.readFileToString(files[i], "UTF-8")) });
		}
		return flows.sort(function (a, b) { return a.flowName < b.flowName ? -1 : a.flowName > b.flowName ? 1 : 0; });
	}

	function preloadRunPlan(request, flow) {
		var started = JavaSystem.nanoTime();
		// the fields of the run request of the Flow: the project, its directory and context of the preload, its source
		var runRequest = {};
		Object.keys(request).forEach(function (key) { if (key !== "flows" && key !== "projectFlows") runRequest[key] = request[key]; });
		runRequest.flowQName = String(flow && flow.flowQName || "");
		runRequest.flowName = String(flow && flow.flowName || "");
		runRequest.flowSource = String(flow && flow.flowSource || "");
		runRequest.input = {};
		runRequest.includeTrace = false;
		var entry = { flowQName: runRequest.flowQName };
		try {
			if (runRequest.flowSource.trim() === "") {
				raise("FLOW_PRELOAD_SOURCE_REQUIRED", "A Flow is preloaded from its source.");
			}
			var resolved = withActiveRequest(runRequest, function () {
				return flowRuntimeService().resolveRunPlan(runRequest, null, flowRuntimeServiceEnv());
			});
			var preparation = resolved.plan && resolved.plan.preparation;
			entry.ok = true;
			entry.blockCount = Object.keys(resolved.plan && resolved.plan.blocks || {}).length;
			if (preparation) entry.preparedNodes = Number(preparation.preparedNodes || 0);
		} catch (e) {
			entry.ok = false;
			entry.error = failure("preload", e).error;
		}
		entry.durationMs = Number(JavaSystem.nanoTime() - started) / 1000000;
		return entry;
	}

	function loadTypeDescriptorFile(types, file, origin) {
		return catalogLoaderService().loadTypeDescriptorFile(types, file, origin, catalogLoaderEnv());
	}

	function loadTypeDir(types, typesDir, origin) {
		return catalogLoaderService().loadTypeDir(types, typesDir, origin, catalogLoaderEnv());
	}

	function typesCacheKey() {
		return catalogLoaderService().typesCacheKey(catalogLoaderEnv());
	}

	function loadTypesUncached() {
		return catalogLoaderService().loadTypesUncached(catalogLoaderEnv());
	}

	function loadTypes() {
		return catalogLoaderService().loadTypes(catalogLoaderEnv());
	}

	// Every descriptor with traits loads them: their cache key lists the traits folders and reads the date and size
	// of each trait file (remote calls on a network file system). A read-only call computes them once.
	function loadTraits(extraDirs) {
		var memo = callFingerprints.get();
		if (!memo) {
			return catalogLoaderService().loadTraits(catalogLoaderEnv(), extraDirs);
		}
		var key = "traits:" + (extraDirs || []).map(function (dir) {
			return String(dir && dir.getAbsolutePath ? dir.getAbsolutePath() : dir);
		}).join("|");
		var known = memo.get(key);
		if (known != null) {
			return known;
		}
		var traits = catalogLoaderService().loadTraits(catalogLoaderEnv(), extraDirs);
		memo.put(key, traits);
		return traits;
	}

	// Properties brought by traits, composed once by the shared module (Engine and frontbuilder).
	function composeTraits(descriptor, extraTraitDirs) {
		var names = Object.prototype.toString.call(descriptor.traits) === "[object Array]" ? descriptor.traits
			: descriptor.traits && typeof descriptor.traits === "object" ? Object.keys(descriptor.traits) : [];
		if (!names.length) return null;
		var traits = loadTraits(extraTraitDirs);
		if (!names.some(function (name) { return traits[name]; })) return null;
		return loadEngineModule("trait-composition.js").compose(descriptor, traits);
	}

	function defaultsHistoryService() {
		return loadEngineModule("defaults-history-service.js");
	}

	function defaultsHistoryEnv() {
		return {
			sourcePaths: sourcePaths(),
			File: File,
			Arrays: Arrays,
			FileUtils: FileUtils,
			canonicalPath: canonicalPath,
			engineDir: engineDir,
			projectDir: projectDir,
			projectNameForRoot: projectNameForRoot,
			flowReferenceRoots: function () {
				return referencedProjectRoots(sourcePaths().root);
			},
			raise: raise
		};
	}

	function referencedProjectRoots(relativePath, explicitProjectRoot) {
		return catalogLoaderService().referencedProjectRoots(
			catalogLoaderEnv(),
			relativePath,
			explicitProjectRoot || projectDir()
		);
	}

	// A step whose block needs a library the project does not reference is refused with the name of this library.
	function withMissingLibrary(callback) {
		try {
			return callback();
		} catch (error) {
			var missing = (Array.isArray(error.details) ? error.details : [error]).map(function (detail) {
				var match = /^(?:UNKNOWN_BLOCK|BLOCK_DEPENDENCY_MISSING)$/.test(String(detail && detail.code || ""))
					&& /(?:Unknown Flow block:|unavailable block) ([\w.]*\w)/.exec(String(detail.message || ""));
				return match ? match[1] : "";
			}).filter(function (name) { return name !== ""; })[0];
			var library = missing ? catalogLoaderService().missingLibraryOf(catalogLoaderEnv(), missing) : "";
			if (library) {
				error.message = "This project needs the library " + library + ", which holds the block " + missing + ".";
				error.hint = "Add a Project reference to " + library + ", save the project, then try again.";
			}
			throw error;
		}
	}

	// What an expression typed in a field leaves open: a bracket, a quote, or "" when all is closed.
	function openedInExpression(text) {
		var open = [], closing = { "(": ")", "[": "]", "{": "}" }, quote = "";
		for (var i = 0; i < text.length; i++) {
			var c = text.charAt(i);
			if (quote) {
				if (c === "\\") i++;
				else if (c === quote) quote = "";
			} else if (c === '"' || c === "'" || c === "`") quote = c;
			else if (closing[c]) open.push(closing[c]);
			else if (c === open[open.length - 1]) open.pop();
		}
		return quote || open.pop() || "";
	}

	// A value refused in a property of a step is told about this value, as it was typed in its field: neither about the
	// text of the Flow and its lines, which its author does not see there, nor when the fault is elsewhere in the Flow.
	function withPropertyRefusal(request, callback) {
		try {
			return callback();
		} catch (error) {
			var mutation = request && request.mutation || {}, value = mutation.value, code = String(error.code || "");
			var property = (/\.props\.([\w$]+)$/.exec(String(mutation.path || "")) || [])[1];
			if (mutation.op !== "replace" || !property || typeof value !== "string" || !request.flowSource
					|| !/^(?:FLOWSCRIPT_CANONICAL_INVALID|FLOWSCRIPT_V3_RENDER_CHANGED_PROGRAM|FLOWSCRIPT_UNBALANCED_SYNTAX)$/.test(code)) throw error;
			try { sourceFromFlowScript(loadBlocks(), flowNameFor(request, {}) || "Flow", request.flowSource); } catch (_faultElsewhere) { throw error; }
			var details = error.details || {}, refused = (Array.isArray(details) ? details : []).filter(function (detail) {
				return detail && detail.severity === "error" && detail.property === property;
			})[0];
			var message = refused ? String(refused.message).replace(/^Invalid FlowScript expression for [\w.$]+: /, "") : "";
			var embedded = value.lastIndexOf("${") > value.lastIndexOf("}"), opened = openedInExpression(value);
			if (embedded) {
				error.message = "This value opens ${ without closing it with }.";
				error.hint = "Write ${input.name} to use a value in a text, or remove ${ to keep the text as it is.";
			} else if (code === "FLOWSCRIPT_UNBALANCED_SYNTAX" || /JavaScript syntax error|FLOWSCRIPT_UNBALANCED_SYNTAX/.test(String(details.reason || ""))
					|| /^Invalid expression near: *$/.test(message)) {
				error.message = opened ? "This expression is not complete: " + opened + " is missing."
					: "This expression is not complete, or an operator is missing between two of its parts.";
				error.hint = "Check its brackets, its quotes and its operators. Example: input.status === \"OPEN\".";
			} else if (refused) {
				// (the field shows one sentence: its advice goes with it)
				error.message = refused.hint ? message.replace(/\.?$/, ". ") + refused.hint : message;
				error.hint = "";
			} else if (details.hint) {
				error.message = "This expression cannot be written in a property of a step. " + details.hint;
				error.hint = "";
			}
			throw error;
		}
	}

	function projectBlockCodeFile(name) {
		var dir = projectBlocksDir();
		if (!dir) {
			raise("PROJECT_BLOCKS_UNAVAILABLE", "Project blocks are unavailable.",
				null, "Run through a Flow requestable or set __flowProjectDir in standalone tests.");
		}
		return new File(dir, blockCodeDescriptorFileName(name));
	}

	function flowLibraryFile(name) {
		return flowLibraryService().libraryFile(name, flowLibraryServiceEnv());
	}

	function listFlowLibraries() {
		return flowLibraryService().list(flowLibraryServiceEnv());
	}

	function loadFlowLibrary(name) {
		if (sharedRuntime) {
			var factory = sharedRuntime.prepare("library:" + String(projectDir() || "") + ":" + name, function () {
				var file = flowLibraryFile(name), source = readSourceFile(file);
				var script = compileScript(source, canonicalPath(file), fileFingerprint(file), canonicalPath(file));
				var evaluate = function () {
					var cx = RhinoContext.getCurrentContext();
					return script.exec(cx, compiledScriptScope(cx));
				};
				// A library that declares stateless: true (module state made of constants and thread-safe caches only,
				// the contract of a stateless block implementation) is evaluated once for the runtime, its frozen
				// object serving every run; another one is evaluated for each run, its module state owned by that run.
				var probe = evaluate();
				if (probe && typeof probe === "object" && probe.stateless === true) {
					Object.freeze(probe);
					return function () { return probe; };
				}
				return evaluate;
			});
			return factory();
		}
		return flowLibraryService().load(name, flowLibraryServiceEnv());
	}

	function blockPolicyService() {
		return loadEngineModule("block-policy-service.js");
	}

	function blockPolicyEnv() {
		return {
			sha256Hex: sha256Hex,
			evalCompiledSource: evalCompiledSource,
			raise: raise
		};
	}

	function validateBlockImplementationSource(name, source) {
		return blockPolicyService().validateImplementationSource(name, source, blockPolicyEnv());
	}

	function rhinoImplementationWarnings(name, source) {
		return blockPolicyService().rhinoImplementationWarnings(name, source, blockPolicyEnv());
	}

	function enforceRhinoImplementationPolicy(name, source) {
		return blockPolicyService().enforceRhinoImplementationPolicy(name, source, blockPolicyEnv());
	}

	function validateBlockHooksSource(name, source) {
		return blockPolicyService().validateHooksSource(name, source, blockPolicyEnv());
	}

	function graphBlockDescriptorService() {
		return loadEngineModule("graph-block-descriptor-service.js");
	}

	function graphBlockDescriptorEnv() {
		return {
			normalizeTree: normalizeTree,
			safeFilePart: safeFilePart,
			blockNamespace: blockNamespace,
			blockLocalName: blockLocalName,
			parseYamlSource: parseYamlSource,
			composeTraits: composeTraits,
			raise: raise
		};
	}

	function normalizeGraphBlockProps(definition) {
		return graphBlockDescriptorService().normalizeProps(definition, graphBlockDescriptorEnv());
	}

	function normalizeGraphBlockSlots(definition) {
		return graphBlockDescriptorService().normalizeSlots(definition, graphBlockDescriptorEnv());
	}

	function normalizeGraphBlockUses(definition) {
		return graphBlockDescriptorService().normalizeUses(definition, graphBlockDescriptorEnv());
	}

	function blockImplementation(definition) {
		return graphBlockDescriptorService().implementation(definition, graphBlockDescriptorEnv());
	}


	// The registry contains Java strings only. Every caller parses into its own realm;
	// authoring working copies stay local and never enter the shared registry.
	function sharedMetadataSnapshot(key, revision, build) {
		if (privateDebug || typeof FlowEngineBridge.sharedMetadata !== "function" || sourceDraftsFingerprint()) return build();
		var text = FlowEngineBridge.sharedMetadata(canonicalPath(engineDir()) + "\n" + key, sha256Hex(revision), function () {
			return JSON.stringify(build());
		});
		return JSON.parse(String(text));
	}

	// The engine of the source memo, and the hash of the fingerprint of the code computing what it keeps: Engine.js and
	// its modules. Once per runtime, as the other compiler fingerprints.
	function sourceMemoFingerprint() {
		if (runtimeState.sourceMemoFingerprint === null) {
			runtimeState.sourceMemoFingerprint = {
				engine: canonicalPath(engineDir()),
				code: sha256Hex(fileFingerprint(new File(engineDir(), "Engine.js")) + "\n"
					+ directoryFingerprint(new File(engineDir(), "modules")))
			};
		}
		return runtimeState.sourceMemoFingerprint;
	}

	/**
	 * What is computed from the content of a source (its parse, the descriptor of a block), kept as JSON text: for every
	 * runtime of the server by an engine keeping it (FlowEngineBridge.sharedSourceMemo), else for this runtime. Each
	 * caller parses its own copy, on a build as on a hit: no JavaScript object crosses runtimes, scopes or threads, and a
	 * hit gives what a build gives. Working copies never enter it.
	 *
	 * @param kind what is kept
	 * @param key what it is computed from: its content, and the revisions of the catalogs it is compiled against (an
	 *        entry for each, a block being compiled against the catalog of its project and against the core one)
	 * @param revision what else it depends on, the code computing it added: one entry by key, the last revision
	 */
	function sourceMemo(kind, key, revision, build) {
		var stats = runtimeState.sourceMemoStats[kind] || (runtimeState.sourceMemoStats[kind] = { calls: 0, builds: 0, bypasses: 0 });
		stats.calls++;
		if (sourceDraftsFingerprint()) {
			stats.bypasses++;
			return build();
		}
		var fingerprint = sourceMemoFingerprint();
		var memoKey = kind + "\n" + key;
		var memoRevision = revision ? fingerprint.code + "\n" + sha256Hex(revision) : fingerprint.code;
		function text() {
			stats.builds++;
			return JSON.stringify({ value: build() });
		}
		var kept;
		if (!privateDebug && sourceMemoBridge) {
			kept = FlowEngineBridge.sharedSourceMemo(fingerprint.engine + "\n" + memoKey, memoRevision, text);
		} else {
			// thread-safe in a shared runtime (cache-utils)
			kept = readRuntimeBoundedMapCache(runtimeState.caches.sourceMemo, memoKey, memoRevision);
			if (kept === null || kept === undefined) {
				kept = writeRuntimeBoundedMapCache(runtimeState.caches.sourceMemo, memoKey, memoRevision, text(), "source memo");
			}
		}
		return JSON.parse(String(kept)).value;
	}

	// The revision of a catalog, null for a catalog of no known revision (composed for a call, with helpers of a Flow)
	function catalogMemoRevision(blocks) {
		var fingerprint = blocks && blocks.__flowCatalogFingerprint;
		return fingerprint ? String(fingerprint) : null;
	}

	function sourceMemoBypass(kind) {
		var stats = runtimeState.sourceMemoStats[kind] || (runtimeState.sourceMemoStats[kind] = { calls: 0, builds: 0, bypasses: 0 });
		stats.calls++;
		stats.bypasses++;
	}

	function graphBlockCatalog(definition) {
		// Executable source is irrelevant to the descriptor and must not enter this cache.
		var metadata = {};
		Object.keys(definition || {}).forEach(function (key) {
			if (key !== "__rhinoCode" && key !== "__flowCode" && key !== "__graphDefinition") metadata[key] = definition[key];
		});
		var traits = definition.traits && Object.keys(definition.traits).length ? loadTraits() : null;
		var revision = fileFingerprint(new File(engineDir(), "Engine.js")) + "\n" + fileFingerprint(engineModuleFile("graph-block-descriptor-service.js")) + "\n"
			+ fileFingerprint(engineModuleFile("trait-composition.js")) + "\n"
			+ JSON.stringify(metadata) + "\n" + JSON.stringify(traits);
		return sharedMetadataSnapshot("block-catalog\n" + String(projectDir() || "") + "\n"
			+ String(definition.__flowBlockId || definition.blockId || definition.name || ""), revision, function () {
			return graphBlockDescriptorService().catalog(definition, graphBlockDescriptorEnv());
		});
	}

	function validateGraphBlockDefinition(name, definition) {
		return graphBlockDescriptorService().validateDefinition(name, definition, graphBlockDescriptorEnv());
	}

	function validateGraphBlockSource(name, source) {
		return graphBlockDescriptorService().validateSource(name, source, graphBlockDescriptorEnv());
	}

	function graphBlockDefinitionForWrite(definition) {
		return graphBlockDescriptorService().definitionForWrite(definition, graphBlockDescriptorEnv());
	}

	function blockCodeSourceService() {
		return loadEngineModule("block-code-source-service.js");
	}

	function blockCodeSourceEnv() {
		return {
			normalizeTree: normalizeTree,
			parseFlowScriptMetadataValue: function (text, lineNumber) {
				return sharedMetadataSnapshot("block-header\n" + sha256Hex(String(text)), "1", function () {
					return { value: flowScriptParserService().parseFlowScriptMetadataValue(text, lineNumber, flowScriptParserEnv()) };
				}).value;
			},
			normalizeFlowScriptCode: normalizeFlowScriptCode,
			formatMetadataLiteral: flowScriptInlineValue,
			safeIdentifier: safeIdentifier,
			blockLocalName: blockLocalName,
			blockHooksFileName: blockHooksFileName,
			raise: raise
		};
	}

	function blockMetaSource(meta) {
		return blockCodeSourceService().blockMetaSource(meta, blockCodeSourceEnv());
	}

	function graphBlockRuntimeService() {
		return loadEngineModule("graph-block-runtime-service.js");
	}

	function graphBlockRuntimeEnv() {
		return sharedRuntime ? sharedRuntime.prepare("env:graphBlockRuntimeEnv", create_graphBlockRuntimeEnv) : create_graphBlockRuntimeEnv();
	}

	function create_graphBlockRuntimeEnv() {
		if (graphBlockRuntimeEnvInstance) {
			return graphBlockRuntimeEnvInstance;
		}
		graphBlockRuntimeEnvInstance = {
			sharedRuntime: sharedRuntime,
			// file: the file of the implementation, or the block definition holding it
			implementationFactory: function (source, name, file) {
				var script = compileScript(source, name, sha256Hex(source), file ? canonicalPath(file) : null);
				return function () {
					var cx = RhinoContext.getCurrentContext();
					return script.exec(cx, compiledScriptScope(cx));
				};
			},
			nodeOutputPath: nodeOutputPath,
			effectiveConfig: effectiveConfig,
			File: File,
			FileUtils: FileUtils,
			canonicalPath: canonicalPath,
			fileFingerprint: fileFingerprint,
			evalCompiledSource: evalCompiledSource,
			normalizeTree: normalizeTree,
			raise: raise,
			blockImplementation: blockImplementation,
			validateBlockImplementationSource: validateBlockImplementationSource,
			validateBlockHooksSource: validateBlockHooksSource,
			parseYamlSource: parseYamlSource,
			graphBlockCatalog: graphBlockCatalog,
			validateGraphBlockSource: validateGraphBlockSource,
			blockIdFromDescriptorFile: blockIdFromDescriptorFile,
			blockName: blockName,
			blockCatalog: blockCatalog,
			nodeProps: nodeProps,
			summaryText: summaryText,
			renderTemplateTree: renderTemplateTree,
			readScopePath: readScopePath,
			graphBlockStackLabel: graphBlockStackLabel,
			compileTemplateTree: compileTemplateTree,
			nanoTime: function () { return JavaSystem.nanoTime(); }
		};
		return graphBlockRuntimeEnvInstance;
	}

	function validateBlockFlowImplementationSource(name, source) {
		return graphBlockRuntimeService().validateBlockFlowImplementationSource(name, source, graphBlockRuntimeEnv());
	}

	function graphBlockFromDefinition(definition, file, origin, provider) {
		return graphBlockRuntimeService().graphBlockFromDefinition(definition, file, origin, provider, graphBlockRuntimeEnv());
	}

	function flowHelperBlockDefinition(helper) {
		helper = normalizeTree(helper || {});
		var name = safeIdentifier(helper.name || "helper");
		return {
			version: 1,
			name: name,
			__flowBlockId: name,
			"private": false,
			visibility: "public",
			icon: "mdi:function-variant",
			description: "Private FlowScript helper.",
			tags: ["helper", "private"],
			props: normalizeTree(helper.props || {}),
			outputs: {
				value: {
					type: "unknown"
				}
			},
			implementation: {
				runtime: "flow"
			},
			__flowHelper: true,
			__graphDefinition: {
				version: 1,
				nodes: normalizeTree(helper.nodes || [])
			}
		};
	}

	function blocksWithFlowHelpers(blocks, definition) {
		definition = normalizeTree(definition || {});
		var helpers = definition.helpers || [];
		if (Object.prototype.toString.call(helpers) !== "[object Array]" || helpers.length === 0) {
			return blocks;
		}
		var out = Object.assign({}, blocks || {});
		if (blocks && blocks.__flowDefaultsHistory) {
			Object.defineProperty(out, "__flowDefaultsHistory", { value: blocks.__flowDefaultsHistory, enumerable: false });
		}
		helpers.forEach(function (helper) {
			var name = safeIdentifier(helper && helper.name || "");
			if (!name) {
				return;
			}
			var helperFile = new File(engineDir(), "helpers/" + safeIconName(name) + ".flow.js");
			out[name] = graphBlockFromDefinition(flowHelperBlockDefinition(helper), helperFile, "helper", "Current Flow");
		});
		return out;
	}

	function balancedObjectEnd(text, open) {
		return blockCodeSourceService().balancedObjectEnd(text, open);
	}

	/**
	 * The _meta header of a block source and the source with that header blanked, by content: the header is kept, with
	 * the declaration blanked as runs of spaces between its line breaks, the blanked source being the source elsewhere.
	 */
	function extractFlowScriptBlockMeta(code) {
		var text = String(code || ""), built = null;
		var extracted = sourceMemo("block-meta", sha256Hex(text), "", function () {
			var found = blockCodeSourceService().extractMeta(text, blockCodeSourceEnv());
			var rest = built = String(found.code);
			if (rest === text) return { meta: found.meta };
			var header = found.header;
			if (header) {
				var range = { meta: found.meta, start: header.start, end: header.end, blank: String(rest.substring(header.start, header.end))
					.split(/(\r\n|\r|\n)/).map(function (part) { return /^[ ]*$/.test(part) ? part.length : part; }) };
				if (blankedBlockMetaCode(text, range) === rest) return range;
			}
			return { meta: found.meta, code: rest };
		});
		if (built !== null) return { meta: extracted.meta, code: built };
		if (extracted.code !== undefined) return { meta: extracted.meta, code: extracted.code };
		return { meta: extracted.meta, code: extracted.start === undefined ? text : blankedBlockMetaCode(text, extracted) };
	}

	function blankedBlockMetaCode(text, range) {
		return text.substring(0, range.start) + range.blank.map(function (part) {
			return typeof part === "number" ? " ".repeat(part) : part;
		}).join("") + text.substring(range.end);
	}

	function unwrapFlowScriptBlockEnvelope(code) {
		return blockCodeSourceService().unwrapFlowScriptBlockEnvelope(code);
	}

	function flowScriptBlockFunctionName(name) {
		return blockCodeSourceService().flowScriptBlockFunctionName(name, blockCodeSourceEnv());
	}

	function normalizeFlowScriptFunctionSyntax(code) {
		return blockCodeSourceService().normalizeFlowScriptFunctionSyntax(code);
	}

	function blockCodeRuntimeFromMeta(meta) {
		return blockCodeSourceService().blockCodeRuntimeFromMeta(meta, blockCodeSourceEnv());
	}

	function ensureFlowScriptBlockFunction(name, code) {
		return blockCodeSourceService().ensureFlowScriptBlockFunction(name, code, blockCodeSourceEnv());
	}

	function flowScriptBlockCodeSource(name, functionCode, meta) {
		return blockCodeSourceService().flowScriptBlockCodeSource(name, functionCode, meta, blockCodeSourceEnv());
	}

	function rhinoBlockCodeSource(name, source, meta) {
		return blockCodeSourceService().rhinoBlockCodeSource(name, source, meta, blockCodeSourceEnv());
	}

	function blockCodeCompilerService() {
		return loadEngineModule("block-code-compiler-service.js");
	}

	// The message of a refused source names its first error and line, for a client that shows the message alone
	// ("FlowScript validation failed." told nothing); every diagnostic stays in the details.
	function validationFailureMessage(prefix, diagnostics) {
		var errors = (diagnostics || []).filter(function (diagnostic) {
			return diagnostic && diagnostic.severity === "error";
		});
		if (!errors.length) {
			return prefix + ".";
		}
		var first = errors[0];
		return prefix + (first.line ? " at line " + first.line : "") + ": " + (first.code ? first.code + ": " : "") +
			String(first.message || "").replace(/\.$/, "") + (first.hint ? ". " + String(first.hint).replace(/\.$/, "") : "") +
			(errors.length > 1 ? ". " + (errors.length - 1) + " more error" + (errors.length > 2 ? "s" : "") + " in the diagnostics." : ".");
	}

	function blockCodeCompilerEnv() {
		return {
			normalizeTree: normalizeTree,
			parseYamlSource: parseYamlSource,
			raise: raise,
			blockLocalName: blockLocalName,
			blockCodeRuntimeFromMeta: blockCodeRuntimeFromMeta,
			validateGraphBlockDefinition: validateGraphBlockDefinition,
			extractFlowScriptBlockMeta: extractFlowScriptBlockMeta,
			ensureFlowScriptBlockFunction: ensureFlowScriptBlockFunction,
			graphBlockCatalog: graphBlockCatalog,
			flowScriptValidateRequest: flowScriptValidateRequest,
			flowScriptCorrectSource: flowScriptCorrectSource,
			flowCodeProposal: function(blocks,request,code,revision) { return flowCodeService().flowCodeProposal(blocks,request,code,revision,flowCodeServiceEnv()); },
			flowScriptBlockCodeSource: flowScriptBlockCodeSource,
			rhinoBlockCodeSource: rhinoBlockCodeSource,
			sha256Hex: sha256Hex,
			validationFailureMessage: validationFailureMessage,
			validateBlockImplementationSource: validateBlockImplementationSource,
			rhinoImplementationWarnings: rhinoImplementationWarnings,
			enforceRhinoImplementationPolicy: enforceRhinoImplementationPolicy
		};
	}

	function flowScriptBlockDescriptorFromMeta(name, meta, graphDefinition, code) {
		return blockCodeCompilerService().flowScriptBlockDescriptorFromMeta(name, meta, graphDefinition, code, blockCodeCompilerEnv());
	}

	function flowScriptBlockMetaFromRequest(name, request) {
		return blockCodeCompilerService().flowScriptBlockMetaFromRequest(name, request, blockCodeCompilerEnv());
	}

	function compileFlowScriptBlockCode(blocks, name, code, request) {
		return blockCodeCompilerService().compileFlowScriptBlockCode(blocks, name, code, request, blockCodeCompilerEnv());
	}

	function compileRhinoBlockCode(name, code, request) {
		return blockCodeCompilerService().compileRhinoBlockCode(name, code, request, blockCodeCompilerEnv());
	}

	function compileProjectBlockCode(blocks, name, code, request) {
		return blockCodeCompilerService().compileProjectBlockCode(blocks, name, code, request, blockCodeCompilerEnv());
	}

	/**
	 * The Java packages of the project of the call: the Convertigo bridge binds Packages to the class path of the project
	 * (its libs, those of the projects it references, then the engine) for the time of a call.
	 */
	function projectPackages() {
		return Packages;
	}

	/** @return the identifier of the class path of the project of the call, empty for an engine without it */
	function projectGeneration() {
		return typeof __flowGenerationId === "undefined" || __flowGenerationId === null ? "" : String(__flowGenerationId);
	}

	/**
	 * @return a class of the class path of the project of the call (as the helpers of libs/src, compiled by the server
	 *         into the class path of the projects referencing lib_flow_engine), looked up by its full name (see
	 *         engineClass); null when that class path has no such class. A shared runtime serves a single generation of
	 *         the class path: the answer is looked up once per generation and kept in the registry of the runtime, which
	 *         ends with it, the class wrapped for the shared scope (the Packages of a call wrap it for the scope of that
	 *         call, which the registry must not keep). A runtime serving every project (Studio,
	 *         convertigo.javascript.stateless not set) keeps no class of a project: it looks the class up at each call.
	 */
	function projectClass(name) {
		name = String(name);
		if (sharedRuntime) {
			// in a JavaScript holder, as in engineClass
			return sharedRuntime.prepare("class:" + projectGeneration() + "\n" + name, function () {
				var found = projectPackages()[name];
				return Object.freeze({ value: typeof found === "function" ? new NativeJavaClass(globalScope, found.__javaObject__) : null });
			}).value;
		}
		var found = projectPackages()[name];
		return typeof found === "function" ? found : null;
	}

	function blockFileLoaderService() {
		return loadEngineModule("block-file-loader-service.js");
	}

	function blockFileLoaderEnv() {
		return {
			FileUtils: FileUtils,
			sourceForFile: sourceForFile,
			sha256Hex: sha256Hex,
			blockCompilerFingerprint: blockArtifactCompilerFingerprint(),
			catalogContextKey: blockCatalogContextKey,
			projectGeneration: projectGeneration,
			blockSourceFingerprint: function (file) {
				var draft = frontendDraftForFile(currentActiveRequest(), file);
				return draft === null ? fileFingerprint(file) : "draft:" + sha256Hex(draft);
			},
			readBlockArtifact: function (key, fingerprint) {
				return readRuntimeMapCache(runtimeState.caches.blockArtifacts, key, fingerprint);
			},
			writeBlockArtifact: function (key, fingerprint, value) {
				return writeRuntimeMapCache(runtimeState.caches.blockArtifacts, key, fingerprint, value,
					"compiled Flow block artifacts");
			},
			createBlockMaterializationLock: function () { return new ReentrantLock(); },
			// the descriptor compiled from the source of a block file, by content and catalog revision
			compiledBlockDescriptor: function (blocks, name, code, origin, provider) {
				var catalog = catalogMemoRevision(blocks);
				var request = { allowPrimitiveRhino: origin !== "project", catalogRevision: catalog };
				if (catalog === null) {
					sourceMemoBypass("block-descriptor");
					return compileProjectBlockCode(blocks, name, code, request).descriptor;
				}
				var text = String(code);
				var generation = origin === "project" || origin === "reference" ? projectGeneration() : "";
				return sourceMemo("block-descriptor", String(projectDir() || "") + "\n" + String(provider || origin || "unknown") + "."
					+ String(name) + "\n" + String(origin || "") + "\n" + sha256Hex(text) + "\n" + sha256Hex(catalog), generation, function () {
					return compileProjectBlockCode(blocks, name, text, request).descriptor;
				});
			},
			normalizeTree: normalizeTree,
			raise: raise,
			blockIdFromDescriptorFile: blockIdFromDescriptorFile,
			compileProjectBlockCode: compileProjectBlockCode,
			graphBlockFromDefinition: graphBlockFromDefinition,
			extractFlowScriptBlockMeta: extractFlowScriptBlockMeta,
			flowScriptBlockMetaFromRequest: flowScriptBlockMetaFromRequest,
			blockCodeRuntimeFromMeta: blockCodeRuntimeFromMeta,
			flowScriptBlockDescriptorFromMeta: flowScriptBlockDescriptorFromMeta,
			graphBlockCatalog: graphBlockCatalog,
			validateGraphBlockSource: validateGraphBlockSource
		};
	}

	function loadFlowScriptBlockFile(blocks, file, origin, provider, blocksDir) {
		return blockFileLoaderService().loadFlowScriptBlockFile(blocks, file, origin, provider, blocksDir, blockFileLoaderEnv());
	}

	function reserveFlowScriptBlockFile(blocks, file, origin, provider, blocksDir) {
		return blockFileLoaderService().reserveFlowScriptBlockFile(blocks, file, origin, provider, blocksDir, blockFileLoaderEnv());
	}

	function materializeFlowScriptBlock(blocks, name, runtime) {
		return blockFileLoaderService().materializeFlowScriptBlock(blocks, name, runtime);
	}

	function escapeRegExp(text) {
		return blockCodeSourceService().escapeRegExp(text);
	}

	function renameBlockImplementationSource(source, fromName, toName) {
		return blockCodeSourceService().renameBlockImplementationSource(source, fromName, toName);
	}

	function renameFlowScriptFunctionSource(source, fromName, toName) {
		return blockCodeSourceService().renameFlowScriptFunctionSource(source, fromName, toName, blockCodeSourceEnv());
	}

	function duplicateBlockCodeSource(source, fromName, toName, hasHooks) {
		return blockCodeSourceService().duplicateBlockCodeSource(source, fromName, toName, hasHooks, blockCodeSourceEnv());
	}

	function blockAuthoringService() {
		return loadEngineModule("block-authoring-service.js");
	}

	function blockAuthoringEnv() {
		return {
			sourcePaths: sourcePaths(),
			renderFlowScript: renderFlowScript,
			File: File,
			FileUtils: FileUtils,
			normalizeTree: normalizeTree,
			parseYamlSource: parseYamlSource,
			raise: raise,
			blockImplementation: blockImplementation,
			blockFlowFileName: blockFlowFileName,
			blockFileName: blockFileName,
			blockHooksFileName: blockHooksFileName,
			blockLocalName: blockLocalName,
			projectBlockCodeFile: projectBlockCodeFile,
			projectBlocksDir: projectBlocksDir,
			projectDir: projectDir,
			validateGraphBlockDefinition: validateGraphBlockDefinition,
			graphBlockDefinitionForWrite: graphBlockDefinitionForWrite,
			validateBlockFlowImplementationSource: validateBlockFlowImplementationSource,
			flowScriptBlockCodeSource: flowScriptBlockCodeSource,
			sourceFromDefinition: sourceFromDefinition,
			validateBlockImplementationSource: validateBlockImplementationSource,
			enforceRhinoImplementationPolicy: enforceRhinoImplementationPolicy,
			rhinoBlockCodeSource: rhinoBlockCodeSource,
			validateBlockHooksSource: validateBlockHooksSource,
			compileProjectBlockCode: compileProjectBlockCode,
			publicBlockDescriptor: publicBlockDescriptor,
			blockDescriptor: blockDescriptor,
			loadFlowScriptBlockFile: loadFlowScriptBlockFile,
			flowProviderName: flowProviderName,
			getBlockSource: getBlockSource,
			duplicateBlockCodeSource: duplicateBlockCodeSource,
			blockWritten: projectBlockWritten
		};
	}

	// The engine writes a project block file itself (block code-set, code-patch, create, edit, duplicate): Convertigo
	// did not write it, so it is told, as for the sources the Studio and the MCP write. The other runtimes of the server
	// then drop what they compiled with the previous block (the run plans of the Flows calling it), instead of running it
	// until their next probe of the files, at most once a minute. This runtime clears its own catalog at once.
	function projectBlockWritten(file) {
		invalidateBlockCatalogCaches();
		notifySourceMutation({ projectDir: String(projectDir() || ""), path: String(file.getAbsolutePath()) });
	}

	function canonicalBlockDefinition(name, request) {
		return blockAuthoringService().canonicalBlockDefinition(name, request, blockAuthoringEnv());
	}

	function blockCodeMetaFromDefinition(definition) {
		return blockAuthoringService().blockCodeMetaFromDefinition(definition, blockAuthoringEnv());
	}

	function canonicalBlockCodeFromDefinitionSource(blocks, name, definition, implementationSource, request) {
		return blockAuthoringService().canonicalBlockCodeFromDefinitionSource(blocks, name, definition, implementationSource, request, blockAuthoringEnv());
	}

	function setProjectBlockCode(blocks, name, request) {
		var result = blockAuthoringService().setProjectBlockCode(blocks, name, request, blockAuthoringEnv());
		invalidateBlockCatalogCaches();
		return result;
	}

	function createProjectBlock(blocks, name, request, overwrite) {
		return blockAuthoringService().createProjectBlock(blocks, name, request, overwrite, blockAuthoringEnv());
	}

	function editProjectBlock(blocks, name, request) {
		return blockAuthoringService().editProjectBlock(blocks, name, request, blockAuthoringEnv());
	}

	function duplicateProjectBlock(blocks, fromName, toName, overwrite) {
		return blockAuthoringService().duplicateProjectBlock(blocks, fromName, toName, overwrite, blockAuthoringEnv());
	}

	function blockSourceService() {
		return loadEngineModule("block-source-service.js");
	}

	function blockSourceEnv() {
		return {
			blockCandidates: function (blocks, wanted, limit) { return flowScriptBlockCandidates(blocks, wanted, limit, true); },
			sources: sourceView(currentActiveRequest()),
			File: File,
			FileUtils: FileUtils,
			normalizeTree: normalizeTree,
			validateGraphBlockSource: validateGraphBlockSource,
			blockDescriptor: blockDescriptor,
			blockImplementation: blockImplementation,
			summaryBlockDescriptor: summaryBlockDescriptor,
			compactBlockDescriptor: compactBlockDescriptor,
			sourceFromDefinition: sourceFromDefinition,
			sha256Hex: sha256Hex,
			raise: raise
		};
	}

	function publicBlockDescriptor(descriptor) {
		return blockSourceService().publicDescriptor(descriptor, blockSourceEnv());
	}

	function sourceLength(path) {
		return blockSourceService().sourceLength(path, blockSourceEnv());
	}

	function getBlockSource(blocks, name, args) {
		// Source inspection is an explicit request for one block. Keep catalog loading
		// descriptor-only, but materialize this block so canonical code and runtime
		// sources remain available to block-get/code-get authoring calls.
		var materialized = materializeFlowScriptBlock(blocks, String(name || ""));
		// A shared catalog retains its immutable placeholder. Its resolved block is
		// returned separately and must supply the implementation to detached plans.
		return blockSourceService().getSource(blocks, name, args, blockSourceEnv(), materialized);
	}

	function typeDescriptorService() {
		return loadEngineModule("type-descriptor-service.js");
	}

	function typeDescriptorEnv() {
		return {
			sources: sourceView(currentActiveRequest()),
			sourcePaths: sourcePaths(),
			File: File,
			FileUtils: FileUtils,
			projectTypesDir: projectTypesDir,
			typeDescriptorFileName: typeDescriptorFileName,
			normalizeTree: normalizeTree,
			parseYamlSource: parseYamlSource,
			toYamlSource: toYamlSource,
			loadTypeDescriptorFile: loadTypeDescriptorFile,
			typeDescriptor: typeDescriptor,
			catalogTypes: catalogTypes,
			blockDescriptor: blockDescriptor,
			loadTypes: loadTypes,
			raise: raise
		};
	}

	function projectTypeDescriptorFile(name) {
		return typeDescriptorService().projectTypeDescriptorFile(name, typeDescriptorEnv());
	}

	function validateTypeDescriptorDefinition(name, definition) {
		return typeDescriptorService().validateDefinition(name, definition, typeDescriptorEnv());
	}

	function validateTypeDescriptorSource(name, source) {
		return typeDescriptorService().validateSource(name, source, typeDescriptorEnv());
	}

	function typeDescriptorSourceForWriteRequest(name, request) {
		return typeDescriptorService().sourceForWriteRequest(name, request, typeDescriptorEnv());
	}

	function createProjectType(types, name, request, overwrite) {
		return typeDescriptorService().createProjectType(types, name, request, overwrite, typeDescriptorEnv());
	}

	function getTypeSource(types, name) {
		return typeDescriptorService().getTypeSource(types, name, typeDescriptorEnv());
	}

	function typeList(blocks) {
		return typeDescriptorService().typeList(blocks, typeDescriptorEnv());
	}

	function flowStorageService() {
		return loadEngineModule("flow-storage-service.js");
	}

	function flowStorageEnv() {
		return {
			sources: sourceView(currentActiveRequest()),
			sourcePaths: sourcePaths(),
			File: File,
			Arrays: Arrays,
			FileUtils: FileUtils,
			engineDir: engineDir,
			projectFlowsDir: projectFlowsDir,
			projectFragmentsDir: projectFragmentsDir,
			flowFileName: flowFileName,
			flowCodeFileName: flowCodeFileName,
			fragmentFileName: fragmentFileName,
			parseYamlSource: parseYamlSource,
			raise: raise
		};
	}

	function projectFlowFile(name) {
		return flowStorageService().projectFlowCodeFile(name, flowStorageEnv());
	}

	function projectFlowCodeFile(name) {
		return flowStorageService().projectFlowCodeFile(name, flowStorageEnv());
	}

	function flowNameFromFile(file) {
		return flowStorageService().flowNameFromFile(file);
	}

	function projectFlowStorage(name) {
		return flowStorageService().projectFlowStorage(name, flowStorageEnv());
	}

	function projectFragmentFile(name) {
		return flowStorageService().projectFragmentFile(name, flowStorageEnv());
	}

	function fragmentCandidates(name) {
		return flowStorageService().fragmentCandidates(name, flowStorageEnv());
	}

	function fragmentFile(name) {
		return flowStorageService().fragmentFile(name, flowStorageEnv());
	}

	function readFragment(name) {
		return flowStorageService().readFragment(name, flowStorageEnv());
	}

	function listProjectFlows() {
		var listed = flowStorageService().listProjectFlows(flowStorageEnv());
		var items = flowCodeService().memoryDraftQNames(projectDir()).filter(function (qname) {
			return flowCodeService().flowCodeDraftRead(qname.substring(qname.lastIndexOf(".") + 1), { qname: qname }, flowCodeServiceEnv()) != null;
		}).map(function (qname) { return { kind: "flow", qname: qname }; });
		listed.unsavedSources = { count: items.length, items: items };
		return listed;
	}

	function listProjectFragments() {
		return flowStorageService().listProjectFragments(flowStorageEnv());
	}

	function flowRepositoryService() {
		return loadEngineModule("flow-repository-service.js");
	}

	function flowRepositoryEnv() {
		return {
			sources: sourceView(currentActiveRequest()),
			sourcePaths: sourcePaths(),
			File: File,
			Arrays: Arrays,
			FileUtils: FileUtils,
			normalizeFlowScriptFunctionSyntax: normalizeFlowScriptFunctionSyntax,
			parseFlowScript: parseFlowScript,
			validateFlowScriptDefinition: validateFlowScriptDefinition,
			stripFlowScriptMetadata: stripFlowScriptMetadata,
			sourceFromDefinition: sourceFromDefinition,
			projectFlowStorage: projectFlowStorage,
			readProjectFlowWorkingCopy: readProjectFlowWorkingCopy,
			readProjectFlowWorkingCode: readProjectFlowWorkingCode,
			parseSource: parseSource,
			raise: raise,
			sha256Hex: sha256Hex,
			flowNameFromFile: flowNameFromFile,
			isSampleFlowName: isSampleFlowName,
			loadBlocks: loadBlocks,
			listProjectFlows: listProjectFlows,
			projectDir: projectDir,
			currentProjectName: currentProjectName,
			projectNameForRoot: projectNameForRoot,
			canonicalPath: canonicalPath,
			flowProjectRootFromFlowDir: flowProjectRootFromFlowDir,
			engineDir: engineDir,
			flowProviderName: flowProviderName,
			flowCodeFileName: flowCodeFileName,
			syncProjectFlowInputs: syncProjectFlowInputs
		};
	}

	// The Flow model of a FlowScript source, by content and catalog revision: its parse, check and YAML source
	function sourceFromFlowScript(blocks, name, code, description) {
		var catalog = catalogMemoRevision(blocks);
		var text = String(code === undefined || code === null ? "" : code);
		var compiled;
		if (catalog === null) {
			sourceMemoBypass("flow-source");
			compiled = flowRepositoryService().sourceFromFlowScript(blocks, name, text, flowRepositoryEnv(), description);
		} else {
			var key = String(projectDir() || "") + "\n" + String(name) + "\n" + sha256Hex(text) + "\n" + sha256Hex(catalog);
			compiled = sourceMemo("flow-source", description ? key + "\ndescription" : key, "", function () {
				return flowRepositoryService().sourceFromFlowScript(blocks, name, text, flowRepositoryEnv(), description);
			});
		}
		// Content caches stay independent of an editor session. Apply session names to a fresh model afterwards.
		// The model recovered from a missing block names nothing for the session.
		if (!description) implicitNameState(name,compiled.definition,false,true);
		compiled.source = sourceFromDefinition(compiled.definition);
		return compiled;
	}

	function getProjectFlow(name) {
		var blocks = arguments.length > 1 ? arguments[1] : null;
		var request = arguments.length > 2 ? arguments[2] : null;
		return flowRepositoryService().getProjectFlow(name, blocks, request, flowRepositoryEnv());
	}

	function projectFlowBeanLookup(name, request) {
		var dir = projectDir();
		request = request || {};
		var projectName = currentProjectName(request);
		if (!projectName && dir) {
			projectName = projectNameForRoot(dir);
		}
		if (!projectName || !name) {
			return {
				flow: null,
				projectName: projectName || "",
				flowName: String(name || ""),
				reason: !projectName ? "missing-project-name" : "missing-flow-name"
			};
		}
		try {
			var engine = Packages.com.twinsoft.convertigo.engine.Engine;
			if (!engine.theApp || !engine.theApp.databaseObjectsManager) {
				return {
					flow: null,
					projectName: projectName,
					flowName: String(name),
					reason: "database-objects-manager-unavailable"
				};
			}
			var project = engine.theApp.databaseObjectsManager.getOriginalProjectByName(projectName, false);
			if (!project) {
				return {
					flow: null,
					projectName: projectName,
					flowName: String(name),
					reason: "project-not-found"
				};
			}
			var sequence = project.getSequenceByName(String(name));
			if (!sequence) {
				return {
					flow: null,
					projectName: projectName,
					flowName: String(name),
					reason: "sequence-not-found"
				};
			}
			var flowClass = Packages.java.lang.Class.forName("com.twinsoft.convertigo.beans.flow.Flow");
			if (!flowClass.isAssignableFrom(sequence.getClass())) {
				return {
					flow: null,
					projectName: projectName,
					flowName: String(name),
					reason: "sequence-is-not-flow"
				};
			}
			return {
				flow: sequence,
				projectName: projectName,
				flowName: String(name),
				reason: ""
			};
		} catch (e) {
			return {
				flow: null,
				projectName: projectName,
				flowName: String(name),
				reason: String(e && e.message || e)
			};
		}
	}

	function projectFlowBean(name, request) {
		return projectFlowBeanLookup(name, request).flow;
	}

	function nativePropertyContract() { return loadEngineModule("native-property-contract.js"); }
	function nativeFlowMetadata(meta, code, rewrite) {
		return code === undefined ? nativePropertyContract().metadata(meta || {}, loadEngineModule("type-conversion.js"))
			: nativePropertyContract().sourceMetadata(String(code), meta || {}, loadEngineModule("type-conversion.js"), rewrite === true, flowScriptParserService().sourceEnd);
	}

	function syncProjectFlowInputs(name, inputDefinitions, args) {
		// Preflight before even reading a native variable (that read can reenter Java synchronization).
		var native = nativeFlowMetadata(Object.assign({}, args && args.flowMetadata || {}, {inputs:inputDefinitions || {}}));
		inputDefinitions = native.value.inputs;
		args = Object.assign({}, args || {}, {flowMetadata:native.value});
		var lookup = projectFlowBeanLookup(name, args);
		var flow = lookup.flow;
		if (!flow || !inputDefinitions || typeof inputDefinitions !== "object") {
			return {
				synced: false,
				created: [],
				updated: [],
				projectName: lookup.projectName || "",
				flowName: lookup.flowName || String(name || ""),
				reason: lookup.reason || "invalid-input-definitions"
			};
		}
		var RequestableVariable = Packages.com.twinsoft.convertigo.beans.variables.RequestableVariable;
		var RequestableMultiValuedVariable = Packages.com.twinsoft.convertigo.beans.variables.RequestableMultiValuedVariable;
		var created = [];
		var updated = [];
		var metadataUpdated = [];
		var metadata = args && args.flowMetadata || {};

		if (metadata.authenticatedContextRequired !== undefined) {
			if (typeof metadata.authenticatedContextRequired !== "boolean") raise("FLOW_AUTHENTICATION_INVALID", "_flow.authenticatedContextRequired must be a boolean.");
			if (Boolean(flow.getAuthenticatedContextRequired()) !== metadata.authenticatedContextRequired) {
				flow.setAuthenticatedContextRequired(metadata.authenticatedContextRequired);
				metadataUpdated.push("authenticatedContextRequired");
			}
		}
		function sameValue(left, right) {
			if (left === right) {
				return true;
			}
			if (left === null || left === undefined || right === null || right === undefined) {
				return left === right;
			}
			return String(left) === String(right);
		}
		function setStringIfChanged(variable, getter, setter, value) {
			if (value === undefined || value === null) {
				return false;
			}
			var next = String(value);
			var current = variable[getter] ? variable[getter]() : "";
			if (sameValue(current, next)) {
				return false;
			}
			variable[setter](next);
			return true;
		}
		function setBooleanIfChanged(variable, getter, setter, value) {
			if (value === undefined || value === null) {
				return false;
			}
			var next = Boolean(value);
			var current = variable[getter] ? String(variable[getter]()) === "true" : false;
			if (current === next) {
				return false;
			}
			variable[setter](next);
			return true;
		}
		// As Flow.flowInputDefaultValue in Java: Convertigo variables persist scalars and rows. An object or an
		// array default reaching setValueOrNull as a script object is read back as "[object Object]": rows
		// become scalars, nested structures become JSON text.
		function flowInputDefaultValue(value, multiValued) {
			if (value === undefined || value === null) {
				return value;
			}
			function scalar(item) {
				return item !== null && typeof item === "object" ? JSON.stringify(item) : item;
			}
			if (!multiValued) {
				return scalar(value);
			}
			var rows = new Packages.java.util.ArrayList();
			(Array.isArray(value) ? value : [value]).forEach(function (item) {
				if (item !== undefined && item !== null) {
					rows.add(scalar(item));
				}
			});
			return rows;
		}
		// A default naming symbols (${name}) is kept as the source value of the variable, saved as is, and used
		// compiled, as the bean properties of the former sequences: compare with that source value.
		function setDefaultIfChanged(variable, value) {
			if (value === undefined) {
				return false;
			}
			var next = value === null ? null : value;
			var source = null;
			try {
				source = variable.getCompilablePropertySourceValue ? variable.getCompilablePropertySourceValue("value") : null;
			} catch (_noSourceValue) {
			}
			var current = source !== null && source !== undefined ? source
				: variable.getValueOrNull ? variable.getValueOrNull() : undefined;
			if (sameValue(current, next)) {
				return false;
			}
			if (typeof next === "string" && variable.compileProperty) {
				variable.setValueOrNull(variable.compileProperty("value", next));
			} else {
				if (variable.removeCompilablePropertySourceValue) {
					variable.removeCompilablePropertySourceValue("value");
				}
				variable.setValueOrNull(next);
			}
			return true;
		}
		var keys = Object.keys(inputDefinitions).filter(function (key) {
			return !!String(key || "").match(/^[A-Za-z_$][\w$]*$/) && String(key).indexOf("__") !== 0;
		}).sort();
		keys.forEach(function (key) {
			var definition = normalizeTree(inputDefinitions[key] || {});
			var type = String(definition.type || definition.kind || "string").toLowerCase();
			var existing = flow.getVariable(key);
			var variable = existing;
			var changed = false;
			if (!variable) {
				variable = type === "array" || definition.multi === true || definition.multiValued === true
					? new RequestableMultiValuedVariable()
					: new RequestableVariable();
				variable.setName(key);
				changed = true;
			}
			if (definition.description !== undefined) {
				changed = setStringIfChanged(variable, "getDescription", "setDescription", definition.description) || changed;
			} else if (!existing) {
				variable.setDescription("Flow input " + key);
			}
			changed = setDefaultIfChanged(variable, flowInputDefaultValue(definition.default,
				variable instanceof RequestableMultiValuedVariable)) || changed;
			changed = setBooleanIfChanged(variable, "isRequired", "setRequired", definition.required) || changed;
			changed = setBooleanIfChanged(variable, "getIsFileUpload", "setIsFileUpload", definition.isFileUpload) || changed;
			if (definition.visibility !== undefined) {
				var visibility = definition.visibility;
				if (typeof visibility !== "number" || !isFinite(visibility) || Math.floor(visibility) !== visibility || visibility < -1 || visibility > 15) {
					raise("FLOW_INPUT_VISIBILITY_INVALID", "input." + key + ".visibility must be -1 or an integer bitmask from 0 to 15.");
				}
				if (Number(variable.getVisibility()) !== visibility) { variable.setVisibility(visibility); changed = true; }
			}
			if (variable.setSchemaType) {
				changed = setStringIfChanged(variable, "getSchemaType", "setSchemaType", flowInputSchemaType(type)) || changed;
			}
			if (!existing) {
				flow.addVariable(variable);
				created.push(key);
			} else if (changed) {
				updated.push(key);
			}
		});
		if (created.length || updated.length || metadataUpdated.length) {
			flow.changed();
		}
		return {
			synced: true,
			created: created,
			updated: updated,
			normalizations: native.normalizations,
			metadataUpdated: metadataUpdated,
			projectName: lookup.projectName || "",
			flowName: lookup.flowName || String(name || "")
		};
	}

	function flowInputSchemaType(type) {
		switch (String(type || "").toLowerCase()) {
		case "boolean":
		case "bool":
			return "xsd:boolean";
		case "integer":
		case "int":
			return "xsd:integer";
		case "number":
		case "double":
		case "float":
			return "xsd:double";
		default:
			return "xsd:string";
		}
	}

	function flowInputDefinitionsFromDefinition(definition) {
		definition = definition || {};
		var meta = definition.flow || definition._flow || {};
		var inputs = meta.inputs || meta.input || definition.inputs || definition.input || {};
		return inputs && typeof inputs === "object" ? normalizeTree(inputs) : {};
	}

	function flowInputDefinitionsFromFlowScriptMetadata(meta) {
		meta = meta || {};
		var inputs = meta.inputs || meta.input || {};
		return inputs && typeof inputs === "object" ? normalizeTree(inputs) : {};
	}

	// @return the Convertigo accessibility (Private, Hidden, Public) declared by _flow.accessibility, null without it
	function flowAccessibilityFromMetadata(meta) {
		var value = meta && meta.accessibility;
		if (value === undefined || value === null) {
			return null;
		}
		var name = String(value).trim().toLowerCase();
		if (!/^(private|hidden|public)$/.test(name)) {
			raise("FLOW_ACCESSIBILITY_INVALID", "_flow.accessibility must be \"private\", \"hidden\" or \"public\".");
		}
		return name.charAt(0).toUpperCase() + name.substring(1);
	}

	function syncProjectFlowInputsRequest(request, blocks) {
		request = request || {};
		var name = String(request.name || request.flowName || "");
		if (!name && request.flowQName) {
			var parts = String(request.flowQName).split(".");
			name = parts[parts.length - 1];
		}
		var flowSource = String(request.flowSource || "");
		var flowMetadata = isFlowScriptSource(flowSource)
			? parseFlowScriptTopLevelObjectFromCode(flowSource, "flow")
			: null;
		var declaredMetadata = flowMetadata !== null;
		var inputDefinitions = flowInputDefinitionsFromFlowScriptMetadata(flowMetadata);
		if (!declaredMetadata && !Object.keys(inputDefinitions).length) {
			var definition = parseSource(sourceForFlowRequest(request, blocks || loadBlocks()));
			inputDefinitions = flowInputDefinitionsFromDefinition(definition);
			flowMetadata = definition.flow || definition._flow || {};
		}
		var native = nativeFlowMetadata(flowMetadata || {}, flowSource, false);
		flowMetadata = native.value;
		inputDefinitions = flowInputDefinitionsFromFlowScriptMetadata(flowMetadata);
		var inputSync = request.metadataOnly !== true && (Object.keys(inputDefinitions).length || flowMetadata && flowMetadata.authenticatedContextRequired !== undefined)
			? syncProjectFlowInputs(name, inputDefinitions, Object.assign({}, request, { flowMetadata: flowMetadata }))
			: { synced: false, created: [], updated: [] };
		var response = {
			ok: true,
			flowName: name,
			projectName: currentProjectName(request),
			projectDir: String(projectDir() || ""),
			metadataOnly: declaredMetadata,
			normalizations: native.normalizations,
			inputDefinitions: inputDefinitions,
			inputSync: inputSync,
			flowMetadata: flowMetadata && flowMetadata.authenticatedContextRequired !== undefined ? { authenticatedContextRequired: flowMetadata.authenticatedContextRequired } : {}
		};
		// Only a declared accessibility is sent: Java reads a JSON null as a null text.
		var accessibility = flowAccessibilityFromMetadata(flowMetadata);
		if (accessibility !== null) {
			response.accessibility = accessibility;
		}
		return response;
	}

	function readProjectFlowWorkingCode(name, draftOnly) {
		var flow = projectFlowBean(name);
		if (!flow || (draftOnly === true && !flow.isFlowSourceDirty())) {
			return null;
		}
		var file = flow.getFlowSourceFile();
		var code = String(flow.getFlowSource());
		return {
			name: String(name),
			format: "flowscript",
			file: file ? String(file.getAbsolutePath()) : "",
			codeFile: file ? String(file.getAbsolutePath()) : "",
			code: code,
			revision: sha256Hex(code),
			dirty: Boolean(flow.isFlowSourceDirty()),
			draft: Boolean(flow.isFlowSourceDirty())
		};
	}

	function readProjectFlowWorkingCopy(name, blocks, draftOnly) {
		var working = readProjectFlowWorkingCode(name, draftOnly);
		if (!working) {
			return null;
		}
		var compiled = sourceFromFlowScript(blocks || loadBlocks(), name, working.code);
		return Object.assign({}, working, {
			sourceFile: "",
			source: compiled.source,
			definition: compiled.definition,
			diagnostics: compiled.diagnostics
		});
	}

	function writeProjectFlowWorkingCode(name, code, args) {
		var flow = projectFlowBean(name);
		if (!flow) {
			return null;
		}
		code = String(code || "");
		flow.setFlowSource(code);
		if (args && (args.official === true || args.promote === true || args.save === true)) {
			flow.saveFlowSourceFile();
		}
		return readProjectFlowWorkingCode(name, false);
	}

	function writeProjectFlowWorkingCopy(blocks, name, source, args) {
		var flow = projectFlowBean(name);
		if (!flow) {
			return null;
		}
		var code = flowScriptMirrorCode(blocks || loadBlocks(), name, source, args || {});
		return writeProjectFlowWorkingCode(name, code, args);
	}

	function discardProjectFlowWorkingCopy(name) {
		var flow = projectFlowBean(name);
		if (!flow || !flow.isFlowSourceDirty()) {
			return false;
		}
		flow.discardFlowSource();
		return true;
	}

	// A Flow without a loaded Flow object (new, or file only) has no owner for its working copy: the FlowEngine of
	// its loaded project keeps it with the other source working copies, shared by every runtime of the pool and by
	// the Studio, and kept across engine cache clears (a mirror in this runtime's memory was not).
	function loadedFlowSourceDraftTarget(name, request) {
		try {
			var engine = Packages.com.twinsoft.convertigo.engine.Engine;
			if (!name || !engine.theApp || !engine.theApp.databaseObjectsManager) {
				return null;
			}
			var projectName = currentProjectName(request || {}) || projectNameForRoot(projectDir());
			var project = projectName ? engine.theApp.databaseObjectsManager.getOriginalProjectByName(String(projectName), false) : null;
			var flowEngine = project ? project.getFlowEngine() : null;
			var file = flowEngine ? projectFlowCodeFile(name) : null;
			return file ? { flowEngine: flowEngine, path: String(file.getCanonicalPath()) } : null;
		} catch (e) {
			return null;
		}
	}

	function writeLoadedFlowSourceDraft(name, code, request) {
		var target = loadedFlowSourceDraftTarget(name, request);
		if (!target) {
			return null;
		}
		var sources = new Packages.java.util.LinkedHashMap();
		sources.put(target.path, String(code));
		target.flowEngine.setSources(sources);
		return { file: target.path, codeFile: target.path, revision: sha256Hex(String(code)) };
	}

	function readLoadedFlowSourceDraft(name, request) {
		var target = loadedFlowSourceDraftTarget(name, request);
		if (!target || !target.flowEngine.isSourceDirty(target.path) || !target.flowEngine.hasSource(target.path)) {
			return null;
		}
		var code = String(target.flowEngine.getSource(target.path));
		return { file: target.path, codeFile: target.path, code: code, revision: sha256Hex(code) };
	}

	function discardLoadedFlowSourceDraft(name, request) {
		var target = loadedFlowSourceDraftTarget(name, request);
		return !!target && target.flowEngine.isSourceDirty(target.path) && target.flowEngine.discardSource(target.path) === true;
	}

	function listFlowsFromRoot(root, projectName, origin, samplesOnly) {
		return flowRepositoryService().listFlowsFromRoot(root, projectName, origin, samplesOnly, flowRepositoryEnv());
	}

	function visibleSearchFlows(request) {
		return flowRepositoryService().visibleSearchFlows(request, flowRepositoryEnv());
	}

	function sourceFromDefinition(definition) {
		var normalized = canonicalFlowDefinition(definition || {});
		if (normalized.version === undefined || normalized.version === null) {
			normalized.version = 1;
		}
		if (!normalized.nodes && !normalized.contracts && !normalized.bindings && !normalized.input && !normalized.output && !normalized.outputs) {
			normalized.nodes = [];
		}
		return toYamlSource(normalized);
	}

	function flowScriptRendererService() {
		return loadEngineModule("flow-script-renderer-service.js");
	}

	function flowScriptRendererEnv() {
		return {
			templateSyntax: templateSyntax(),
			rewriteExpressionReferences: flowScriptParserService().rewriteExpressionReferences,
			sourceAttributeNameCodec: sourceAttributeNameCodec,
			File: File,
			FileUtils: FileUtils,
			normalizeTree: normalizeTree,
			flowScriptPropKind: flowScriptPropKind,
			blockName: blockName,
			childSlotNamesForMutation: childSlotNamesForMutation,
			childSlotParams: childSlotParams,
			parseSource: parseSource,
			analyzeFlowDefinition: analyzeFlowDefinition,
			safeIdentifier: safeIdentifier,
			normalizeFlowScriptFunctionSyntax: normalizeFlowScriptFunctionSyntax,
			projectFlowCodeFile: projectFlowCodeFile,
			flowCodeFileFromYamlFile: flowCodeFileFromYamlFile,
			sourceForWriteRequest: sourceForWriteRequest,
			sha256Hex: sha256Hex,
			sourceFromDefinition: sourceFromDefinition,
			flowScriptValidateRequest: flowScriptValidateRequest,
			blocksWithFlowHelpers: blocksWithFlowHelpers,
			renderFlowScriptV3: renderFlowScriptV3
		};
	}

	function flowScriptV3RendererService() {
		return loadEngineModule("flowscript-v3-renderer.js");
	}

	// The rendering guard reads v3 through the same Java reader used by the code tools.
	function readFlowScriptV3Definition(blocks, code) {
		return stripFlowScriptMetadata(parseFlowScript(blocks, code));
	}

	// The v3 text of a definition, kept only when reading it back gives the same definition (flowscript-v3.md, 14).
	function flowScriptV3RendererEnv(blocks) {
		return Object.assign(flowScriptRendererEnv(), {
			v2Renderer: flowScriptRendererService(),
			comparableDefinition: flowCodeService().comparableDefinition,
			readV3Definition: function (_renderBlocks, _name, code) { return readFlowScriptV3Definition(blocks, code); },
			destinationProperty: function (catalog, block) {
				var descriptor = blockCatalog(catalog && catalog[block]) || {}, props = descriptor.props || {};
				var keys = Object.keys(props).filter(function (key) {
					return props[key] && props[key].declares === "out" && destinationContract().isWriteProperty(descriptor, key);
				});
				return keys.length === 1 ? keys[0] : "";
			},
			propertyBindsCurrent: function (catalog, block, key) {
				var descriptor = blockCatalog(catalog && catalog[block]) || {};
				var prop = descriptor.props && descriptor.props[key];
				return !!(prop && prop.current);
			}
		});
	}

	function renderFlowScriptV3(blocks, name, definition, request) {
		var env = flowScriptV3RendererEnv(blocks);
		var renderBlocks = blocksWithFlowHelpers ? blocksWithFlowHelpers(blocks, definition) : blocks;
		env.renderBlocks = renderBlocks;
		return flowScriptV3RendererService().renderGuarded(renderBlocks, name, definition, request || {}, env);
	}

	// The definition of a FlowScript text with the places of what it reads (the statement of each node, the expression of
	// each property). A text of sourceVersion 2 has the places the same text of version 3 has; null for another text, and
	// for one that holds a form of version 2 only.
	function flowScriptPlaces(blocks, code) {
		var header = parseFlowScriptTopLevelObjectFromCode(code, "flow");
		if (header && header.sourceVersion === 3) return parseFlowScript(blocks, code, { positions: true });
		if (!header || header.sourceVersion !== 2) return null;
		var read = code.replace(/(\bsourceVersion"?\s*:\s*)2\b/, "$13");
		try { return parseFlowScript(blocks, read, { positions: true }); } catch (refused) { return null; }
	}

	// A tree mutation on a FlowScript text written by hand: the text of what changed, or of the statement that holds
	// it, and nothing else of the source (flowscript-v3-local-edit.js). Kept only when reading it gives the mutated
	// definition, as the guard of a rendering (or the definition the answer gives, for a const or a let renamed with
	// its reads); null when the whole source is to be written again. gone: the steps of before that left the tree;
	// onlyRemoved: the mutation removes, and changes nothing else.
	function flowScriptLocalEdit(blocks, code, before, after, gone, onlyRemoved) {
		var places = flowScriptPlaces(blocks, code);
		if (!places) return null;
		var env = flowScriptV3RendererEnv(blocks), v3 = flowScriptV3RendererService();
		var renderBlocks = blocksWithFlowHelpers ? blocksWithFlowHelpers(blocks, after) : blocks;
		env.renderBlocks = renderBlocks;
		// a comment emptied is no comment and "Is active" checked again is no directive: their line leaves the text
		function compared(definition) {
			var copy = v3.guardDefinition(definition);
			function clear(nodes) {
				(nodes || []).forEach(function (node) {
					if (!node || typeof node !== "object") return;
					if (node.comment === "") delete node.comment;
					if (node.disabled === false) delete node.disabled;
					Object.keys(node).forEach(function (key) { if (key !== "props" && Array.isArray(node[key])) clear(node[key]); });
				});
			}
			clear(copy.nodes);
			(copy.helpers || []).forEach(function (helper) { clear(helper.nodes); });
			return env.comparableDefinition(copy);
		}
		var expected = compared(after);
		return loadEngineModule("flowscript-v3-local-edit.js").edit(code, places, before, after, {
			comparable: env.comparableDefinition,
			gone: gone || [],
			declarable: v3.declarable,
			pieces: function (definition, options) { return v3.create(renderBlocks, definition, Object.assign({ declare: true }, options), env); },
			// the definition of a text that says the same with its comments read at another step (one that ends a line belongs
			// to the step after it), for a mutation that only removes steps; null for another text
			regrouped: function (text) {
				if (!onlyRemoved) return null;
				function parts(definition) {
					var comments = [], copy = JSON.parse(compared(definition));
					// the steps only: what their properties hold is data
					function bare(nodes) {
						return (nodes || []).filter(function (node) {
							if (!node || typeof node !== "object") return true;
							if (node.block === "comment") { comments.push(node.props); return false; }
							if (node.comment !== undefined) { comments.push(node.comment); delete node.comment; }
							Object.keys(node).forEach(function (key) { if (key !== "props" && Array.isArray(node[key])) node[key] = bare(node[key]); });
							return true;
						});
					}
					copy.nodes = bare(copy.nodes);
					(copy.helpers || []).forEach(function (helper) { helper.nodes = bare(helper.nodes); });
					return [JSON.stringify(copy), JSON.stringify(comments)];
				}
				try {
					var read = readFlowScriptV3Definition(blocks, text), wanted = parts(after);
					if (parts(read)[0] !== wanted[0] || parts(before)[1] !== wanted[1]) return null;
					return Object.assign({}, after, { nodes: read.nodes }, read.helpers ? { helpers: read.helpers } : {});
				} catch (refused) { return null; }
			},
			reads: function (text, definition) {
				try { return compared(readFlowScriptV3Definition(blocks, text)) === (definition ? compared(definition) : expected); }
				catch (refused) { return false; }
			}
		});
	}

	// FlowScript v2 to v3 (lot L2): the definition of a v2 text written in v3 and read back; nothing is saved.
	function flowCodeMigrateV3Request(blocks, request) {
		request = request || {};
		var name = String(request.name || request.flowName || "Flow"), code = String(request.code || "");
		var definition = request.definition && typeof request.definition === "object" ? request.definition : readFlowScriptV3Definition(blocks, code);
		if (definition.flow && definition.flow.sourceVersion === 3 && request.rerender !== true) {
			return { ok: true, name: name, sourceVersion: 3, migrated: false, code: code };
		}
		var target = JSON.parse(JSON.stringify(definition));
		target.flow = Object.assign({ sourceVersion: 3 }, definition.flow || {}, { sourceVersion: 3 });
		var rendered = renderFlowScriptV3(blocks, name, target, request);
		return {
			ok: rendered.ok === true,
			name: name,
			sourceVersion: definition.flow && definition.flow.sourceVersion === 3 ? 3 : 2,
			migrated: rendered.ok === true,
			code: rendered.ok ? rendered.code : "",
			reason: rendered.ok ? "" : rendered.reason,
			natural: rendered.natural || 0,
			called: rendered.called || [],
			attempts: rendered.attempts || 0,
			// the text with every natural form, before the guard sent some back to their call form (not saved)
			naturalCode: rendered.naturalCode !== rendered.code ? rendered.naturalCode : undefined
		};
	}

	function flowScriptString(value) {
		return flowScriptRendererService().flowScriptString(value, flowScriptRendererEnv());
	}

	function flowScriptInlineValue(value) {
		return flowScriptRendererService().flowScriptInlineValue(value, flowScriptRendererEnv());
	}

	function renderFlowScriptExpression(expr, locals) {
		return flowScriptRendererService().renderFlowScriptExpression(expr, locals, flowScriptRendererEnv());
	}

	function flowScriptTemplateLiteralPart(text) {
		return flowScriptRendererService().flowScriptTemplateLiteralPart(text);
	}

	function renderFlowScriptTemplateLiteral(text, locals) {
		return flowScriptRendererService().renderFlowScriptTemplateLiteral(text, locals, flowScriptRendererEnv());
	}

	function renderFlowScriptValue(blocks, node, key, value, locals) {
		return flowScriptRendererService().renderFlowScriptValue(blocks, node, key, value, locals, flowScriptRendererEnv());
	}

	function flowScriptArgKeys(node, slotNames) {
		return flowScriptRendererService().flowScriptArgKeys(node, slotNames);
	}

	function flowScriptSlotNames(blocks, node) {
		return flowScriptRendererService().flowScriptSlotNames(blocks, node, flowScriptRendererEnv());
	}

	function flowScriptHasTopLevelReturn(nodes) {
		return flowScriptRendererService().flowScriptHasTopLevelReturn(nodes, flowScriptRendererEnv());
	}

	function renderFlowScriptNodes(blocks, nodes, depth, lines, locals) {
		return flowScriptRendererService().renderFlowScriptNodes(blocks, nodes, depth, lines, locals, flowScriptRendererEnv());
	}

	function renderFlowScript(blocks, name, flowSource, request) {
		return flowScriptRendererService().renderFlowScript(blocks, name, flowSource, request, flowScriptRendererEnv());
	}

	function normalizeFlowScriptCode(code) {
		return flowScriptRendererService().normalizeFlowScriptCode(code, flowScriptRendererEnv());
	}

	function stripFlowScriptMirrorHeader(code) {
		return flowScriptRendererService().stripFlowScriptMirrorHeader(code);
	}

	function flowScriptMirrorCode(blocks, name, source, args) {
		return flowScriptRendererService().flowScriptMirrorCode(blocks, name, source, args, flowScriptRendererEnv());
	}

	function writeProjectFlowCodeMirror(blocks, name, source, args) {
		return flowScriptRendererService().writeProjectFlowCodeMirror(blocks, name, source, args, flowScriptRendererEnv());
	}

	function writeProjectFlowCodeCanonical(blocks, name, source, args) {
		return flowScriptRendererService().writeProjectFlowCodeCanonical(blocks, name, source, args, flowScriptRendererEnv());
	}

	function writeFlowCodeMirrorFile(blocks, name, source, file, args) {
		return flowScriptRendererService().writeFlowCodeMirrorFile(blocks, name, source, file, args, flowScriptRendererEnv());
	}

	function writeFlowCodeMirrorRequest(request, blocks) {
		return flowScriptRendererService().writeFlowCodeMirrorRequest(request, blocks, flowScriptRendererEnv());
	}

	function flowScriptCodeFromMirror(blocks, name, source, request) {
		return flowScriptRendererService().flowScriptCodeFromMirror(blocks, name, source, request, flowScriptRendererEnv());
	}

	function flowScriptParserService() {
		return loadEngineModule("flow-script-parser-service.js");
	}

	function flowScriptParserEnv() {
		return {
			blockCandidates: flowScriptBlockCandidates,
			blockCandidateDecision: flowScriptBlockCandidateDecision,
			templateSyntax: templateSyntax(),
			destinationContract: destinationContract(),
			sourceAttributeNameCodec: sourceAttributeNameCodec,
			parseYamlSource: parseYamlSource,
			normalizeTree: normalizeTree,
			raise: raise,
			isScopePath: isScopePath,
			objectPathParts: objectPathParts,
			blockCatalog: blockCatalog,
			safeIdentifier: safeIdentifier,
			blockLocalName: blockLocalName,
			balancedObjectEnd: balancedObjectEnd,
			canonicalFlowDefinition: canonicalFlowDefinition,
			normalizeFlowScriptFunctionSyntax: normalizeFlowScriptFunctionSyntax,
			regularExpressionAdvice: function (text, start) { return expressionUtils().regularExpressionAdvice(text, start); },
			regularExpressionHint: function (text, start) { return expressionUtils().regularExpressionHint(text, start); }
		};
	}

	function sourceAttributeNameCodec() {
		return loadEngineModule("source-attribute-name-codec.js");
	}

	function parseFlowScriptArgs(text, lineNumber) {
		return flowScriptParserService().parseFlowScriptArgs(text, lineNumber, flowScriptParserEnv());
	}

	function stripFlowScriptComment(line) {
		return flowScriptParserService().stripFlowScriptComment(line, flowScriptParserEnv());
	}

	function addFlowScriptNode(target, node) {
		return flowScriptParserService().addFlowScriptNode(target, node, flowScriptParserEnv());
	}

	function flowScriptBalance(text) {
		return flowScriptParserService().flowScriptBalance(text, flowScriptParserEnv());
	}

	function flowScriptStatementComplete(text) {
		return flowScriptParserService().flowScriptStatementComplete(text, flowScriptParserEnv());
	}

	function flowScriptBalanceProblem(balance) {
		return flowScriptParserService().flowScriptBalanceProblem(balance, flowScriptParserEnv());
	}

	function flowScriptMissingClosers(balance) {
		return flowScriptParserService().flowScriptMissingClosers(balance, flowScriptParserEnv());
	}

	function flowScriptMissingGroupClosers(balance) {
		return flowScriptParserService().flowScriptMissingGroupClosers(balance, flowScriptParserEnv());
	}

	function flowScriptStatements(code) {
		return flowScriptParserService().flowScriptStatements(code, flowScriptParserEnv());
	}

	function stripFlowScriptSemicolon(text) {
		return flowScriptParserService().stripFlowScriptSemicolon(text, flowScriptParserEnv());
	}

	function splitFlowScriptTopLevel(text, separator) {
		return flowScriptParserService().splitFlowScriptTopLevel(text, separator, flowScriptParserEnv());
	}

	function isFlowScriptQuoted(text) {
		return flowScriptParserService().isFlowScriptQuoted(text, flowScriptParserEnv());
	}

	function isFlowScriptTemplateLiteral(text) {
		return flowScriptParserService().isFlowScriptTemplateLiteral(text, flowScriptParserEnv());
	}

	function unquoteFlowScriptString(text) {
		return flowScriptParserService().unquoteFlowScriptString(text, flowScriptParserEnv());
	}

	function isFlowScriptObjectLiteral(text) {
		return flowScriptParserService().isFlowScriptObjectLiteral(text, flowScriptParserEnv());
	}

	function isFlowScriptArrayLiteral(text) {
		return flowScriptParserService().isFlowScriptArrayLiteral(text, flowScriptParserEnv());
	}

	function parseFlowScriptObjectLiteral(text, lineNumber) {
		return flowScriptParserService().parseFlowScriptObjectLiteral(text, lineNumber, flowScriptParserEnv());
	}

	function flowScriptPropKind(blocks, block, key) {
		return flowScriptParserService().flowScriptPropKind(blocks, block, key, flowScriptParserEnv());
	}

	function flowScriptRewriteExpression(expr, locals) {
		return flowScriptParserService().flowScriptRewriteExpression(expr, locals, flowScriptParserEnv());
	}

	function flowScriptExpressionFromToken(token, locals) {
		return flowScriptParserService().flowScriptExpressionFromToken(token, locals, flowScriptParserEnv());
	}

	function flowScriptPathFromToken(token, locals) {
		return flowScriptParserService().flowScriptPathFromToken(token, locals, flowScriptParserEnv());
	}

	function flowScriptLiteralTokenValue(token, lineNumber) {
		return flowScriptParserService().flowScriptLiteralTokenValue(token, lineNumber, flowScriptParserEnv());
	}

	function flowScriptValueObjectFromToken(token, locals, lineNumber) {
		return flowScriptParserService().flowScriptValueObjectFromToken(token, locals, lineNumber, flowScriptParserEnv());
	}

	function flowScriptValueArrayFromToken(token, locals, lineNumber) {
		return flowScriptParserService().flowScriptValueArrayFromToken(token, locals, lineNumber, flowScriptParserEnv());
	}

	function flowScriptTemplateLiteralToTemplate(token, locals, lineNumber) {
		return flowScriptParserService().flowScriptTemplateLiteralToTemplate(token, locals, lineNumber, flowScriptParserEnv());
	}

	function flowScriptValueFromToken(token, locals, lineNumber) {
		return flowScriptParserService().flowScriptValueFromToken(token, locals, lineNumber, flowScriptParserEnv());
	}

	function normalizeNaturalFlowScriptProps(blocks, block, parsed, locals, lineNumber) {
		return flowScriptParserService().normalizeNaturalFlowScriptProps(blocks, block, parsed, locals, lineNumber, flowScriptParserEnv());
	}

	function parseNaturalFlowScriptCall(text) {
		return flowScriptParserService().parseNaturalFlowScriptCall(text, flowScriptParserEnv());
	}

	function parseNaturalFlowScriptCallWithBody(text) {
		return flowScriptParserService().parseNaturalFlowScriptCallWithBody(text, flowScriptParserEnv());
	}

	function capitalizedIdentifier(value) {
		return flowScriptParserService().capitalizedIdentifier(value, flowScriptParserEnv());
	}

	function naturalFlowScriptObjectFields(text) {
		return flowScriptParserService().naturalFlowScriptObjectFields(text, flowScriptParserEnv());
	}

	function naturalFlowScriptJsonObjectNode(id, outPath, fields, locals, lineNumber) {
		return flowScriptParserService().naturalFlowScriptJsonObjectNode(id, outPath, fields, locals, lineNumber, flowScriptParserEnv());
	}

	function buildNaturalListMapBlockCallNodes(blocks, imports, varName, itemToken, callToken, locals, lineNumber) {
		return flowScriptParserService().buildNaturalListMapBlockCallNodes(blocks, imports, varName, itemToken, callToken, locals, lineNumber, flowScriptParserEnv());
	}

	function buildNaturalListMapObjectArgNodes(blocks, imports, varName, arg, locals, lineNumber) {
		return flowScriptParserService().buildNaturalListMapObjectArgNodes(blocks, imports, varName, arg, locals, lineNumber, flowScriptParserEnv());
	}

	function buildNaturalListMapNodes(blocks, imports, varName, args, locals, lineNumber) {
		return flowScriptParserService().buildNaturalListMapNodes(blocks, imports, varName, args, locals, lineNumber, flowScriptParserEnv());
	}

	function buildNaturalFlowScriptCall(blocks, imports, locals, varName, rhs, lineNumber) {
		return flowScriptParserService().buildNaturalFlowScriptCall(blocks, imports, locals, varName, rhs, lineNumber, flowScriptParserEnv());
	}

	function buildNaturalFlowScriptAssignment(blocks, imports, locals, varName, rhs, lineNumber) {
		return flowScriptParserService().buildNaturalFlowScriptAssignment(blocks, imports, locals, varName, rhs, lineNumber, flowScriptParserEnv());
	}

	function buildNaturalScopeAssignment(blocks, imports, locals, scopePath, rhs, lineNumber) {
		return flowScriptParserService().buildNaturalScopeAssignment(blocks, imports, locals, scopePath, rhs, lineNumber, flowScriptParserEnv());
	}

	function buildNaturalFlowScriptReturn(expr, locals, lineNumber) {
		return flowScriptParserService().buildNaturalFlowScriptReturn(expr, locals, lineNumber, flowScriptParserEnv());
	}

	function resolveFlowScriptName(name, imports) {
		return flowScriptParserService().resolveFlowScriptName(name, imports, flowScriptParserEnv());
	}

	function parseFlowScriptImport(line, lineNumber, imports) {
		return flowScriptParserService().parseFlowScriptImport(line, lineNumber, imports, flowScriptParserEnv());
	}

	function parseFlowScriptBodyNodes(blocks, imports, locals, body) {
		return flowScriptParserService().parseFlowScriptBodyNodes(blocks, imports, locals, body, flowScriptParserEnv());
	}

	function trackFlowScriptLocalWrite(locals, path) {
		return flowScriptParserService().trackFlowScriptLocalWrite(locals, path, flowScriptParserEnv());
	}

	function trackFlowScriptNodeWrites(locals, node) {
		return flowScriptParserService().trackFlowScriptNodeWrites(locals, node, flowScriptParserEnv());
	}

	function parseFlowScriptStatementsInto(blocks, imports, locals, root, statements) {
		return flowScriptParserService().parseFlowScriptStatementsInto(blocks, imports, locals, root, statements, flowScriptParserEnv());
	}

	function implicitNameState(name, definition, remember, onlyExisting) {
		var key = String(projectDir() || "") + "\n" + name;
		var target = loadedFlowSourceDraftTarget(name, {}), names = null;
		if (target) {
			// A Save invalidates runtime caches. Session names belong to the loaded project instead.
			// Only Java maps/strings cross realms; a weak owner distinguishes a real project Reload.
			var registry = sharedServerJavaMap("flow.engine.implicitNames.v1", null);
			var projectKey = String(projectDir() || "");
			var entry = registry.get(projectKey), ownerId = String(JavaSystem.identityHashCode(target.flowEngine));
			if (!entry || String(entry.get("ownerId")) !== ownerId || entry.get("owner").get() === null) {
				entry = new Packages.org.mozilla.javascript.Synchronizer(function () {
					var kept = registry.get(projectKey);
					if (!kept || String(kept.get("ownerId")) !== ownerId || kept.get("owner").get() === null) {
						kept = new ConcurrentHashMap();
						kept.put("ownerId", ownerId);
						kept.put("owner", new Packages.java.lang.ref.WeakReference(target.flowEngine));
						kept.put("names", new ConcurrentHashMap());
						registry.put(projectKey, kept);
					}
					return kept;
				}, registry)();
			}
			names = entry.get("names");
		}
		var text = names ? names.get(String(name)) : localImplicitNames[key];
		if (!text && onlyExisting) return;
		var service = loadEngineModule("implicit-node-names.js");
		var state = service[remember ? "remember" : "reconcile"](definition,text ? JSON.parse(String(text)) : null);
		var serialized = JSON.stringify(state);
		if (names) names.put(String(name),serialized); else localImplicitNames[key] = serialized;
	}

	function parseFlowScript(blocks, code, options) {
		var definition = flowScriptParserService().parseFlowScript(blocks, code, flowScriptParserEnv(), options);
		if (options && options.nameSession) implicitNameState(options.nameSession,definition,false,options.onlyExisting);
		return definition;
	}

	function parseFlowScriptTopLevelObjectFromCode(code, name) {
		// Only JSON metadata is shared; parser nodes and scopes remain local.
		return sharedMetadataSnapshot("source-header\n" + String(name) + "\n" + sha256Hex(String(code)), "1", function () {
			return { value: flowScriptParserService().parseFlowScriptTopLevelObjectFromCode(code, name, flowScriptParserEnv()) };
		}).value;
	}

	function flowScriptIntentUtils() {
		return loadEngineModule("flowscript-intent-utils.js");
	}

	function flowScriptIntentEnv() {
		return {
			addUnique: addUnique,
			blockDescriptor: blockDescriptor,
			filterVisibleDescriptors: catalogService().filterVisibleDescriptors,
			blockSignature: blockSignature,
			summaryPropertyDescriptor: summaryPropertyDescriptor
		};
	}

	function stripFlowScriptMetadata(value) {
		return flowScriptIntentUtils().stripMetadata(value);
	}

	function flowScriptBlockCandidates(blocks, wanted, limit, publicOnly) {
		return flowScriptIntentUtils().blockCandidates(blocks, wanted, limit, flowScriptIntentEnv(), publicOnly === true);
	}

	function flowScriptBlockCandidateDecision(candidates) {
		return flowScriptIntentUtils().blockCandidateDecision(candidates, authoringSettings(), flowScriptIntentEnv());
	}

	function flowScriptPropertyCandidates(props, wanted, limit) {
		return flowScriptIntentUtils().propertyCandidates(props, wanted, limit, flowScriptIntentEnv());
	}

	function flowScriptValidationService() {
		return loadEngineModule("flow-script-validation-service.js");
	}

	function listPageEnv() {
		return {
			blockName: blockName,
			blockCatalog: readOnlyBlockCatalog,
			flowScriptSlotNames: flowScriptSlotNames,
			templateSyntax: templateSyntax(),
			exactTemplateExpression: exactTemplateExpression,
			inputExpressionTokens: function (text) {
				var expressions = expressionUtils();
				return expressions.flatTokens(expressions.tokenize(text, expressionUtilsEnv()));
			}
		};
	}

	function flowScriptValidationEnv() {
		return Object.assign(listPageEnv(), {
			destinationContract: destinationContract(),
			expressionMethods: expressionUtils().methods,
			nativePropertyContract: nativePropertyContract,
			typeConversion: loadEngineModule("type-conversion.js"),
			normalizeTree: normalizeTree,
			addUnique: addUnique,
			joinPath: joinPath,
			isSchemaMetaKey: isSchemaMetaKey,
			schemaSimpleType: schemaSimpleType,
			schemaForSchemasPath: schemaForSchemasPath,
			validateBlockDependencies: validateBlockDependencies,
			flowScriptArgKeys: flowScriptArgKeys,
			flowScriptBlockCandidates: flowScriptBlockCandidates,
			flowScriptBlockCandidateDecision: flowScriptBlockCandidateDecision,
			flowScriptPropertyCandidates: flowScriptPropertyCandidates,
			tokenizeExpression: tokenizeExpression,
			sourceForFlowRequest: sourceForFlowRequest,
			renderFlowScript: renderFlowScript,
			parseFlowScript: parseFlowScript,
			blocksWithFlowHelpers: blocksWithFlowHelpers,
			stripFlowScriptMetadata: stripFlowScriptMetadata,
			sourceFromDefinition: sourceFromDefinition,
			analyzeFlowSource: analyzeFlowSource,
			sha256Hex: sha256Hex,
			scheduledJobsOfFlow: scheduledJobsOfFlow,
			entityPolicyDefinitionForCheck: function () {
				var file = new File(projectDir(), sourcePaths().path("blocks/app/entityAccess.block.js"));
				if (!file.isFile() || file.length() > 262144) return null;
				var source = String(FileUtils.readFileToString(file, "UTF-8")), extracted = extractFlowScriptBlockMeta(source);
				if (blockCodeRuntimeFromMeta(extracted.meta || {}) !== "flow") return null;
				return {definition: parseFlowScript(loadBlocks(), ensureFlowScriptBlockFunction("app.entityAccess", extracted.code)), file: String(file)};
			},
			entityModelForCheck: function () {
				var file = new File(projectDir(), sourcePaths().path("data/model.yaml"));
				if (!file.isFile() || file.length() > 262144) return null;
				return parseYamlSource(String(FileUtils.readFileToString(file, "UTF-8")), "{}");
			},
			// The Flows of the project that open an entity gateway (they use the entity.applyGateway block), whatever their
			// name; an EntityGateway Flow counts even unreadable. The text is scanned, bounded, without parsing a Flow.
			gatewayFlowsForCheck: function () {
				var dir = projectFlowsDir(), out = [];
				var listed = dir && dir.isDirectory() ? dir.listFiles() : null;
				if (!listed) return out;
				Arrays.asList(listed).toArray().slice(0, 1000).forEach(function (file) {
					var fileName = String(file.getName());
					if (!file.isFile() || !/\.flow\.js$/.test(fileName)) return;
					var flowName = fileName.replace(/\.flow\.js$/, "");
					if (flowName === "EntityGateway") { out.push(flowName); return; }
					if (file.length() > 262144) return;
					try {
						if (/\bentity\.applyGateway\s*\(/.test(String(FileUtils.readFileToString(file, "UTF-8")))) out.push(flowName);
					} catch (_unreadable) { /* a Flow that cannot be read is no gateway the check can name */ }
				});
				return out;
			},
			definitionForCheck: function (name) {
				// Read source without synchronizing beans or executing a target Flow.
				var source = flowRepositoryService().readProjectFlowCode(name, {}, flowRepositoryEnv());
				return source === null ? null : parseFlowScript(loadBlocks(), source.code);
			}
		});
	}

	// The jobs of the server scheduler that can run a Flow of this project, and the accessibility of that Flow as the
	// server holds it. Every job definition naming the Flow counts, enabled or not: scheduled itself, member of a
	// scheduled group (JobGroupJob, whose members are definitions too) or only run on demand; the server starts it without
	// a caller. Nothing without a scheduler (a standalone engine); __flowScheduler stands for it in the tests of the engine
	// ({xml: an object answering getJobs() as the SchedulerXML of the server, accessibility: {"Project.Flow": "Hidden"}}).
	function scheduledJobsOfFlow(name) {
		var flow = String(name || "");
		flow = flow.substring(flow.lastIndexOf(".") + 1);
		var project = projectDir() ? projectNameForRoot(projectDir()) : "";
		var out = { jobs: [], accessibility: "" };
		if (!flow || !project) {
			return out;
		}
		var fake = typeof __flowScheduler !== "undefined" && __flowScheduler ? __flowScheduler : null;
		var app = null;
		try {
			app = fake ? null : Packages.com.twinsoft.convertigo.engine.Engine.theApp;
			var manager = app ? app.schedulerManager : null;
			var xml = fake ? fake.xml : manager ? manager.getSchedulerXML() : null;
			var definitions = xml ? xml.getJobs().toArray() : [];
			for (var i = 0; i < definitions.length; i++) {
				var job = definitions[i];
				if (job && typeof job.getProjectName === "function" && typeof job.getSequenceName === "function" &&
						String(job.getProjectName()) === project && String(job.getSequenceName()) === flow) {
					addUnique(out.jobs, String(job.getName()));
				}
			}
		} catch (unreadable) {
			// A scheduler that cannot be read checks nothing: an authoring check, said in the log of the server.
			try { EngineClass.logEngine.warn("Flow check: the scheduler could not be read for " + project + "." + flow + ": " + unreadable); } catch (standalone) {}
		}
		try {
			if (fake) {
				out.accessibility = String((fake.accessibility || {})[project + "." + flow] || "").toLowerCase();
			} else if (app && out.jobs.length) {
				var owner = app.databaseObjectsManager.getOriginalProjectByName(project, false);
				var requestable = owner ? owner.getSequenceByName(flow) : null;
				if (requestable) {
					out.accessibility = requestable.isPrivateAccessibility() ? "private" : requestable.isHiddenAccessibility() ? "hidden" : "public";
				}
			}
		} catch (absent) {
			out.accessibility = "";
		}
		return out;
	}

	function validateFlowScriptDefinition(blocks, definition) {
		return flowScriptValidationService().validateDefinition(blocks, definition, flowScriptValidationEnv());
	}

	function flowScriptCorrectSource(blocks, code, request) {
		// Compatibility API: suggestions only. A writer never edits submitted text.
		return { code: String(code || ""), fixes: [] };
	}

	function flowScriptValidateRequest(blocks, request) {
		return flowScriptValidationService().validateRequest(blocks, request, flowScriptValidationEnv());
	}

	function intuitiveCallResolver() {
		return loadEngineModule("intuitive-call-resolver.js");
	}

	// The calls of a FlowScript written as JavaScript (globals, guessed block names, positional arguments) mapped onto
	// the catalog as one global patch (intuitive-call-resolver.js). The threshold of autoCorrect is the request's
	// autoCorrectThreshold, else the authoring setting intuitiveCall.autoCorrectConfidence, else 0.9.
	function flowScriptIntuitiveResolve(blocks, code, request) {
		request = request || {};
		var settings = authoringSettings() || {};
		var configured = settings.intuitiveCall && settings.intuitiveCall.autoCorrectConfidence;
		var threshold = request.autoCorrectThreshold !== undefined && request.autoCorrectThreshold !== null && request.autoCorrectThreshold !== ""
			? request.autoCorrectThreshold : configured;
		return intuitiveCallResolver().resolve(blocks, code, { threshold: threshold }, {
			sourceStart: flowScriptParserService().sourceStart,
			sourceEnd: flowScriptParserService().sourceEnd,
			prefixOperatorCount: flowScriptParserService().prefixOperatorCount,
			blockCatalog: readOnlyBlockCatalog,
			blockDescriptor: function (block) { return catalogService().blockDescriptor(block, catalogServiceEnv(), { includeIcons: false }); },
			blockCandidateScore: function (descriptor, wanted) { return flowScriptIntentUtils().blockCandidateScore(descriptor, wanted, flowScriptIntentEnv()); },
			propertyCandidates: flowScriptPropertyCandidates
		});
	}

	function flowScriptIntuitiveApply(code, edits) {
		return intuitiveCallResolver().applyEdits(code, edits);
	}

	// Code consumers that validate later must not analyze the saved source here.
	// The text of a Flow that no longer compiles, with the diagnostics of its compilation: a block it calls changed its
	// contract (a property removed, a block renamed), and reading, rewriting and discarding the Flow repair it.
	function invalidFlowScriptRead(name, request, error) {
		var read = String(error && error.code || "") === "FLOWSCRIPT_CANONICAL_INVALID"
			? flowRepositoryService().readProjectFlowCode(name, request, flowRepositoryEnv())
			: null;
		if (read === null) {
			return null;
		}
		var code = read.code;
		var file = read.codeFile;
		return {
			ok: true,
			name: String(name),
			format: "flowscript",
			canonical: true,
			valid: false,
			file: file,
			codeFile: file,
			codeFromMirror: false,
			codeMirrorStale: false,
			revision: sha256Hex(code),
			code: code,
			sourceHash: "",
			diagnostics: [].concat(error.details || [])
		};
	}

	function flowScriptReadRequest(blocks, request) {
		request = request || {};
		var flow;
		try {
			flow = getProjectFlow(request.name || request.flowName, blocks, request);
		} catch (e) {
			var invalid = invalidFlowScriptRead(request.name || request.flowName, request, e);
			if (invalid) {
				return invalid;
			}
			throw e;
		}
		var codeInfo = flow.format === "flowscript" ? {
			code: flow.code,
			file: flow.codeFile || flow.file,
			fromMirror: false,
			stale: false,
			canonical: true
		} : flowScriptCodeFromMirror(blocks, request.name || request.flowName || flow.name, flow.source, request);
		var code = codeInfo.code;
		return {
			ok: true,
			name: flow.name,
			format: flow.format || "yaml",
			canonical: codeInfo.canonical === true,
			file: flow.file,
			codeFile: codeInfo.file,
			codeFromMirror: codeInfo.fromMirror,
			codeMirrorStale: codeInfo.stale,
			revision: sha256Hex(code),
			code: code,
			sourceHash: sha256Hex(flow.source)
		};
	}

	function flowScriptGetRequest(blocks, request) {
		request = request || {};
		var current = flowScriptReadRequest(blocks, request);
		var validation = flowScriptValidateRequest(blocks, Object.assign({}, request, { code: current.code }));
		current.diagnostics = validation.diagnostics;
		current.next = "Patch with flow-source-patch using revision=" + current.revision + ".";
		return current;
	}

	function flowScriptPatchRequest(blocks, request) {
		request = request || {};
		var name = request.name || request.flowName;
		if (!name) {
			raise("MISSING_FLOW_NAME", "flow-source-patch requires name.");
		}
		var current = flowScriptGetRequest(blocks, request);
		var expectedRevision = request.revision || request.baseRevision || request.baseHash;
		if (expectedRevision && String(expectedRevision) !== current.revision) {
			raise("FLOWSCRIPT_REVISION_MISMATCH", "FlowScript changed since it was read: " + name,
				null, "Call flow-source-get again and regenerate the patch from the new revision.");
		}
		var newCode = request.code !== undefined && request.code !== null
			? String(request.code)
			: applyRequestPatch(current.code, request).content;
		var validation = flowScriptValidateRequest(blocks, Object.assign({}, request, { code: newCode }));
		if (!validation.ok) {
			var error = new Error(validationFailureMessage("FlowScript validation failed", validation.diagnostics));
			error.code = "FLOWSCRIPT_VALIDATION_FAILED";
			error.details = validation.diagnostics;
			error.hint = "Fix the reported line diagnostics and retry with the same latest revision.";
			throw error;
		}
		var saved = request.dryRun === true
			? { ok: true, dryRun: true, source: validation.source, definition: validation.definition }
			: setProjectFlow(blocks, name, validation.source, Object.assign({}, request, { code: newCode }));
		return {
			ok: true,
			name: String(name),
			dryRun: request.dryRun === true,
			oldRevision: current.revision,
			newRevision: saved && saved.codeRevision ? saved.codeRevision : sha256Hex(newCode),
			codeFile: saved && saved.codeFile ? saved.codeFile : current.codeFile,
			code: newCode,
			source: validation.source,
			definition: validation.definition,
			diagnostics: validation.diagnostics,
			saved: saved
		};
	}

	function flowCodeService() {
		return loadEngineModule("flow-code-service.js");
	}

	function flowCodeServiceEnv() {
		return {
			flowScriptHeader: function (code) { return parseFlowScriptTopLevelObjectFromCode(code, "flow"); },
			projectDir: projectDir,
			sourceChangedLines: function (before,after) { return loadEngineModule("source-line-diff.js").changedLines(before,after); },
			parseSource: parseSource,
			parseFlowScript: parseFlowScript,
			sourceFromDefinition: sourceFromDefinition,
			stripFlowScriptMetadata: stripFlowScriptMetadata,
			FileUtils: FileUtils,
			raise: raise,
			validationFailureMessage: validationFailureMessage,
			normalizeFlowScriptFunctionSyntax: normalizeFlowScriptFunctionSyntax,
			currentProjectName: currentProjectName,
			renderFlowScript: renderFlowScript,
			sha256Hex: sha256Hex,
			flowScriptValidateRequest: flowScriptValidateRequest,
			writeProposals: loadEngineModule("flow-write-proposals.js"),
			flowScriptCorrectSource: flowScriptCorrectSource,
			flowScriptSuggestSource: function (blocks, code, request) {
				return flowScriptParserService().correctSource(blocks,code,Object.assign({},request,{autoCorrect:true}),{blockCatalog:readOnlyBlockCatalog,blockCandidates:flowScriptBlockCandidates,blockCandidateDecision:flowScriptBlockCandidateDecision});
			},
			flowScriptIntuitiveResolve: flowScriptIntuitiveResolve,
			flowScriptIntuitiveApply: flowScriptIntuitiveApply,
			inputVariablesFromDefinition: function (definition) { return flowScriptValidationService().inputVariablesFromDefinition(loadBlocks(), definition, flowScriptValidationEnv()); },
			readProjectFlowWorkingCode: readProjectFlowWorkingCode,
			writeProjectFlowWorkingCode: writeProjectFlowWorkingCode,
			discardProjectFlowWorkingCopy: discardProjectFlowWorkingCopy,
			writeLoadedFlowSourceDraft: writeLoadedFlowSourceDraft,
			readLoadedFlowSourceDraft: readLoadedFlowSourceDraft,
			discardLoadedFlowSourceDraft: discardLoadedFlowSourceDraft,
			projectFlowBean: projectFlowBean,
			projectFlowBeanLookup: projectFlowBeanLookup,
			flowScriptReadRequest: flowScriptReadRequest,
			normalizeFlowScriptCode: normalizeFlowScriptCode,
			stripFlowScriptMirrorHeader: stripFlowScriptMirrorHeader,
			setProjectFlow: setProjectFlow,
			syncProjectFlowInputs: syncProjectFlowInputs,
			applyUnifiedPatchText: applyUnifiedPatchText,
			applyRequestPatch: applyRequestPatch,
			getBlockSource: getBlockSource,
			setProjectBlockCode: function(blocks,name,request) { return blockCodeSetRequest(blocks,Object.assign({},request,{name:name})); },
			flowScriptBlockCandidates: flowScriptBlockCandidates,
			flowScriptBlockCandidateDecision: flowScriptBlockCandidateDecision,
			listProjectFlows: listProjectFlows,
			runFlowRequest: runFlowRequest,
			analyzeFlowSource: analyzeFlowSource,
			flowCodeValidationMemo: flowCodeValidationMemo,
			normalizeTree: normalizeTree
		};
	}

	var REPEATED_CALLS_DIAGNOSTIC = "FLOWSCRIPT_REPEATED_EXTERNAL_CALLS";

	// A FlowScript checked once is not checked again while nothing it is checked against changes: code-set, code-check,
	// code-run and code-promote of one revision analyse it once, where each check was about half of the call. Kept for
	// this runtime as JSON text, each caller parsing its own copy, by the hash of the code and the options of the check,
	// for the revision of its catalog and of what its analysis reads besides its code (flowCodeValidationRevision).
	// Corrections for authoring (code-set, code-promote) only raise FLOWSCRIPT_REPEATED_EXTERNAL_CALLS to an error: a
	// check with them and one without answer each other when the complete report has none.
	function flowCodeValidationMemo(blocks, request, name, code, build) {
		request = request || {};
		var catalog = catalogMemoRevision(blocks);
		if (catalog === null || !projectDir()) {
			return build();
		}
		var key = sha256Hex(JSON.stringify([String(projectDir()), String(name || ""), String(request.flowQName || request.qname || ""),
			sha256Hex(String(code === undefined || code === null ? "" : code)), flowCodeValidationOptions(request)]));
		var revision = sha256Hex(catalog + "\n" + flowCodeValidationRevision(request, name));
		var corrections = request.authoringCorrections === true;
		var cache = runtimeState.caches.flowCodeValidations;
		var kept = readRuntimeBoundedMapCache(cache, key, revision);
		if (kept !== null && kept !== undefined) {
			var entry = JSON.parse(String(kept));
			if (entry.corrections === corrections || entry.neutral === true) {
				return entry.validation;
			}
		}
		var validation = build();
		var neutral = !!validation && validation.hasMore !== true && !(validation.diagnostics || []).some(function (diagnostic) {
			return diagnostic && diagnostic.code === REPEATED_CALLS_DIAGNOSTIC;
		});
		var text;
		try {
			text = JSON.stringify({ corrections: corrections, neutral: neutral, validation: validation });
		} catch (notJson) {
			text = undefined;
		}
		if (text !== undefined) {
			writeRuntimeBoundedMapCache(cache, key, revision, new JavaString(text), "FlowScript checks");
		}
		return validation;
	}

	// What the request tells a check besides the code (flow-script-validation-service validateRequest, the analysis).
	function flowCodeValidationOptions(request) {
		var options = {};
		["blockMode", "sourceVersion", "target", "block", "maxDiagnostics", "diagnosticLimit", "diagnosticsLimit", "strictInputContract",
			"skipInputContractWarnings", "sourceBlockName", "blockName", "maxGraphBlockAnalysisDepth", "allowRequestableSchema",
			"config", "engineQName"].forEach(function (key) {
			if (request[key] !== undefined) {
				options[key] = request[key];
			}
		});
		return options;
	}

	// What the analysis of a Flow reads besides its code and its catalog (blocks, types, traits): the code of the engine,
	// the configuration of the project and of its parents, its schemas, the fragments it can use (those of the project
	// and of the engine: flow-storage-service fragmentCandidates, never those of a referenced project, whose discovery
	// would read the descriptor of the engine at each check), the Flows saved in the project (the contract of a called
	// Flow), the working copies of the request but the checked Flow, its tag context, the configuration of the project
	// its HTTP request targets, the symbols, and the generations of the caches and of the data of the server
	// (requestables, writes Convertigo is told about).
	function entityCheckInputsFingerprint() {
		try {
			return ["data/model.yaml", "blocks/app/entityAccess.block.js"].map(function (path) {
				var file = new File(projectDir(), sourcePaths().path(path));
				return file.isFile() ? fileFingerprint(file) : "";
			}).join(":");
		} catch (unreadable) {
			return "";
		}
	}
	function flowCodeValidationRevision(request, name) {
		var own = "";
		try {
			own = String(flowCodeFileName(name) || "");
		} catch (invalidName) {
			own = "";
		}
		// the working copy of the checked Flow is its code
		var drafts = withoutSourceDrafts(request, function (path) {
			var normalized = "/" + String(path).replace(/\\/g, "/");
			return !!own && isFlowSourcePath(path) && normalized.slice(-(own.length + 1)) === "/" + own;
		});
		var root;
		try {
			root = requestRootLayer(request);
		} catch (e) {
			root = String(e && e.code || e);
		}
		var fragments = [directoryFingerprint(projectFragmentsDir()), directoryFingerprint(new File(engineDir(), "fragments"))];
		return [
			engineCodeFingerprint(),
			sha256Hex(JSON.stringify([loadProjectEngineDefinition(), projectConfigService().parentConfigs(projectConfigEnv())])),
			directoryFingerprint(projectSchemasDir()),
			fragments.join("\n"),
			flowCodeBridgeGenerations(),
			sharedRuntime && typeof sharedRuntime.symbolsGeneration === "function" ? String(sharedRuntime.symbolsGeneration()) : "",
			directoryFingerprint(projectFlowsDir()),
			hasNoSourceWorkingCopies(drafts) ? "" : sourceView(drafts).fingerprint(),
			sha256Hex(JSON.stringify(request.tagContext || null)),
			sha256Hex(JSON.stringify(root === undefined ? null : root)),
			// a job scheduled or removed since: the check of the accessibility of the Flow answers again
			sha256Hex(JSON.stringify(scheduledJobsOfFlow(name))),
			// the entity model and the access policy the entity checks read (policy scopes, gateway writes)
			entityCheckInputsFingerprint()
		].join("\n");
	}

	// The generations of the Flow caches (a cache clear) and of the data of every project (a project loaded or reloaded, a
	// write Convertigo is told about), "" for a bridge without them.
	function flowCodeBridgeGenerations() {
		try {
			return (typeof FlowEngineBridge.cacheGeneration === "function" ? String(FlowEngineBridge.cacheGeneration()) : "") + ":" +
				(typeof FlowEngineBridge.dataGeneration === "function" ? String(FlowEngineBridge.dataGeneration()) : "") + ":" +
				String(generatedSchemaEpoch().get());
		} catch (e) {
			return "";
		}
	}

	function flowCodeName(request) {
		return flowCodeService().flowCodeName(request, flowCodeServiceEnv());
	}

	function flowCodeNameFromCode(code) {
		return flowCodeService().flowCodeNameFromCode(code, flowCodeServiceEnv());
	}

	function flowCodeNameOptional(request, code, fallback) {
		return flowCodeService().flowCodeNameOptional(request, code, fallback, flowCodeServiceEnv());
	}

	function flowCodeQName(request, name) {
		return flowCodeService().flowCodeQName(request, name, flowCodeServiceEnv());
	}

	function flowCodeDryRun(request) {
		return flowCodeService().flowCodeDryRun(request, flowCodeServiceEnv());
	}

	function flowCodeDraftMode(request) {
		return flowCodeService().flowCodeDraftMode(request, flowCodeServiceEnv());
	}

	function flowCodeOfficialMode(request) {
		return flowCodeService().flowCodeOfficialMode(request, flowCodeServiceEnv());
	}

	function flowCodeMaxDiagnostics(request) {
		return flowCodeService().flowCodeMaxDiagnostics(request, flowCodeServiceEnv());
	}

	function flowCodeDiagnostics(diagnostics, severity) {
		return flowCodeService().flowCodeDiagnostics(diagnostics, severity, flowCodeServiceEnv());
	}

	function flowCodeDiagnosticReport(diagnostics, request, severity) {
		return flowCodeService().flowCodeDiagnosticReport(diagnostics, request, severity, flowCodeServiceEnv());
	}

	function flowCodeAddDiagnosticReport(out, diagnostics, request, severity) {
		return flowCodeService().flowCodeAddDiagnosticReport(out, diagnostics, request, severity, flowCodeServiceEnv());
	}

	function flowCodeParseDiagnostics(error) {
		return flowCodeService().flowCodeParseDiagnostics(error, flowCodeServiceEnv());
	}

	function flowCodeExceptionDetails(error, request) {
		return flowCodeService().flowCodeExceptionDetails(error, request, flowCodeServiceEnv());
	}

	function flowCodeError(code, message, hint, details) {
		return flowCodeService().flowCodeError(code, message, hint, details, flowCodeServiceEnv());
	}

	function flowCodeRevisionForSource(blocks, name, source, request) {
		return flowCodeService().flowCodeRevisionForSource(blocks, name, source, request, flowCodeServiceEnv());
	}

	function flowCodeValidate(blocks, request, name, code) {
		return flowCodeService().flowCodeValidate(blocks, request, name, code, flowCodeServiceEnv());
	}

	function flowCodeDraftRead(name) {
		return flowCodeService().flowCodeDraftRead(name, flowCodeServiceEnv());
	}

	function flowCodeCurrentForEdit(blocks, request, name, preferDraft) {
		return flowCodeService().flowCodeCurrentForEdit(blocks, request, name, preferDraft, flowCodeServiceEnv());
	}

	function flowCodeGetRequest(blocks, request) {
		return flowCodeService().flowCodeGetRequest(blocks, request, flowCodeServiceEnv());
	}

	function flowCodeOfficialRead(blocks, request, name) {
		return flowCodeService().flowCodeOfficialRead(blocks, request, name, flowCodeServiceEnv());
	}

	function flowCodeStatusRequest(blocks, request) {
		return flowCodeService().flowCodeStatusRequest(blocks, request, flowCodeServiceEnv());
	}

	function flowCodeDiscardRequest(blocks, request) {
		return flowCodeService().flowCodeDiscardRequest(blocks, request, flowCodeServiceEnv());
	}

	function flowCodeDraftSetRequest(blocks, request, name, code) {
		return flowCodeService().flowCodeDraftSetRequest(blocks, request, name, code, flowCodeServiceEnv());
	}

	function flowCodeSetRequest(blocks, request) {
		return flowCodeService().flowCodeSetRequest(blocks, request, flowCodeServiceEnv());
	}

	function flowCodePatchRequest(blocks, request) {
		return flowCodeService().flowCodePatchRequest(blocks, request, flowCodeServiceEnv());
	}

	function blockCodePatchRequest(blocks, request) {
		if (blockCodeTarget(request) === "frontend") {
			return frontendBlockCodePatchRequest(blocks, request);
		}
		return flowCodeService().blockCodePatchRequest(blocks, request, flowCodeServiceEnv());
	}

	function blockCodeGetRequest(blocks, request) {
		if (blockCodeTarget(request) === "frontend") {
			return frontendBlockCodeGetRequest(blocks, request);
		}
		return flowCodeService().blockCodeGetRequest(blocks, request, flowCodeServiceEnv());
	}

	function blockCodeTarget(request) {
		request = request || {};
		var target = String(request.target || request.implementationTarget || request.runtimeTarget || "backend").toLowerCase();
		return target === "browser" ? "frontend" : target;
	}

	function frontendBlockCodeError(code, message, hint) {
		return { code: code, message: message, hint: hint || "" };
	}

	function frontendBlockCodeInfo(blocks, request) {
		request = request || {};
		var name = String(request.name || request.block || "").trim();
		if (!name) {
			raise("MISSING_BLOCK_NAME", "Frontend block code requires name.");
		}
		// The canonical project source is authoritative for authoring. A catalog
		// snapshot may remain hot until the outer Rhino request completes.
		var descriptorFile = projectBlockCodeFile(name);
		var block;
		if (descriptorFile.isFile()) {
			var extracted = extractFlowScriptBlockMeta(String(FileUtils.readFileToString(descriptorFile, "UTF-8")));
			block = { origin: "project", codeFile: String(descriptorFile.getAbsolutePath()), descriptor: extracted.meta || {} };
		} else {
			block = getBlockSource(blocks, name, { detail: "full", includeMeta: true });
		}
		if (block.origin !== "project") {
			raise("BLOCK_NOT_PROJECT_EDITABLE", "Block " + name + " is not project-local.", null,
				"Duplicate the block into the target project before editing its browser implementation.");
		}
		var descriptor = normalizeTree(block.descriptor || {});
		var targets = descriptor.targets || ["backend"];
		var frontend = descriptor.implementations && descriptor.implementations.frontend || {};
		if (targets.indexOf("frontend") === -1 || !frontend.file) {
			raise("BLOCK_NOT_AVAILABLE_ON_TARGET", "Block " + name + " has no frontend implementation.", null,
				"Create it with flow-block-mock targets:[\"frontend\"] or add a declared frontend implementation first.");
		}
		descriptorFile = block.codeFile ? new File(String(block.codeFile)) : descriptorFile;
		var directory = descriptorFile.getParentFile().getCanonicalFile();
		var file = new File(directory, String(frontend.file)).getCanonicalFile();
		var directoryPath = String(directory.getCanonicalPath());
		var filePath = String(file.getCanonicalPath());
		if (filePath !== directoryPath && filePath.indexOf(directoryPath + File.separator) !== 0) {
			raise("FRONTEND_BLOCK_FILE_OUTSIDE_PROJECT", "Frontend implementation escapes its block directory: " + frontend.file);
		}
		return { name: name, block: block, descriptor: descriptor, targets: targets, frontend: frontend, file: file };
	}

	function frontendBlockCodeDiagnostics(info, source) {
		var diagnostics = [];
		if (info.descriptor.mock === true || (info.descriptor.tags || []).indexOf("mock") !== -1) {
			diagnostics.push({
				severity: "warning",
				code: "FRONTEND_BLOCK_MOCK_ACTIVE",
				message: "Frontend block " + info.name + " is still marked as a mock.",
				hint: "After replacing the placeholder, call code-set with target:\"frontend\", finalize:true."
			});
		}
		if (/TODO:\s*replace this explicit frontend mock/i.test(String(source || ""))) {
			diagnostics.push({
				severity: "warning",
				code: "FRONTEND_BLOCK_PLACEHOLDER_CODE",
				message: "Frontend block " + info.name + " still contains generated placeholder code.",
				hint: "Replace the TODO function before finalizing the block."
			});
		}
		return diagnostics;
	}

	function validateFrontendBlockCode(info, code) {
		code = String(code || "").trim();
		if (!code) {
			return { ok: false, diagnostics: [{ severity: "error", code: "MISSING_FRONTEND_BLOCK_CODE", message: "Frontend implementation code is required." }] };
		}
		if (/\b(?:Packages|java\.|javax\.|require\s*\(|process\.|Buffer\b)/.test(code)) {
			return { ok: false, diagnostics: [{
				severity: "error",
				code: "FRONTEND_BLOCK_RUNTIME_FORBIDDEN",
				message: "Frontend block code cannot use JVM or Node.js APIs.",
				hint: "Use a browser-compatible function of one JSON input object."
			}] };
		}
		try {
			var implementation = evalCompiledSource("(" + code + "\n)", "frontend-block:" + info.name, sha256Hex(code));
			if (typeof implementation !== "function") {
				return { ok: false, diagnostics: [{ severity: "error", code: "FRONTEND_BLOCK_FUNCTION_REQUIRED", message: "Frontend implementation must evaluate to one function." }] };
			}
		} catch (e) {
			return { ok: false, diagnostics: [{ severity: "error", code: "FRONTEND_BLOCK_SYNTAX_ERROR", message: String(e && e.message || e) }] };
		}
		return { ok: true, diagnostics: frontendBlockCodeDiagnostics(info, code) };
	}

	function finalizeFrontendBlockCode(info) {
		if (info.targets.length !== 1 || info.targets[0] !== "frontend") {
			return false;
		}
		var descriptorFile = info.block.codeFile ? new File(String(info.block.codeFile)) : projectBlockCodeFile(info.name);
		var source = String(FileUtils.readFileToString(descriptorFile, "UTF-8"));
		var extracted = extractFlowScriptBlockMeta(source);
		var meta = normalizeTree(extracted.meta || {});
		delete meta.mock;
		delete meta.todo;
		if (/^Generated Flow mock\./i.test(String(meta.longDescription || ""))) {
			delete meta.longDescription;
		}
		meta.tags = (meta.tags || []).filter(function (tag) {
			return String(tag).toLowerCase() !== "mock" && String(tag).toLowerCase() !== "todo";
		});
		FileUtils.writeStringToFile(descriptorFile,
			blockMetaSource(meta) + "\n\n" + String(extracted.code || "").trim() + "\n", "UTF-8");
		return true;
	}

	function frontendBlockCodeGetRequest(blocks, request) {
		try {
			var info = frontendBlockCodeInfo(blocks, request);
			if (!info.file.isFile()) {
				return { ok: false, name: info.name, target: "frontend", error: frontendBlockCodeError("FRONTEND_BLOCK_FILE_MISSING",
					"Missing frontend implementation: " + info.frontend.file,
					"Create it with code-set target:\"frontend\"."), warnings: [] };
			}
			var code = String(FileUtils.readFileToString(info.file, "UTF-8"));
			var diagnostics = frontendBlockCodeDiagnostics(info, code);
			return { ok: true, name: info.name, block: info.name, target: "frontend", runtime: "browser", format: "browser-function",
				code: code, revision: sha256Hex(code), codeFile: String(info.file.getAbsolutePath()), descriptor: info.descriptor,
				diagnostics: diagnostics, warnings: diagnostics };
		} catch (e) {
			return { ok: false, name: String(request && (request.name || request.block) || ""), target: "frontend",
				error: frontendBlockCodeError(e.code || "FRONTEND_BLOCK_CODE_GET_FAILED", e.message || String(e), e.hint), warnings: [] };
		}
	}

	function frontendBlockCodeCheckRequest(blocks, request) {
		try {
			var info = frontendBlockCodeInfo(blocks, request);
			var code = request && request.code;
			if ((code === undefined || code === null) && info.file.isFile()) code = FileUtils.readFileToString(info.file, "UTF-8");
			var validation = validateFrontendBlockCode(info, code);
			return { ok: validation.ok, name: info.name, block: info.name, target: "frontend", runtime: "browser",
				revision: validation.ok ? sha256Hex(String(code)) : "", diagnostics: validation.diagnostics,
				warnings: validation.diagnostics.filter(function (item) { return item.severity === "warning"; }) };
		} catch (e) {
			return { ok: false, target: "frontend", error: frontendBlockCodeError(e.code || "FRONTEND_BLOCK_CODE_CHECK_FAILED", e.message || String(e), e.hint), warnings: [] };
		}
	}

	function frontendBlockCodeSetRequest(blocks, request) {
		request = request || {};
		try {
			var info = frontendBlockCodeInfo(blocks, request);
			var code = String(request.code || "");
			var validation = validateFrontendBlockCode(info, code);
			if (!validation.ok) return { ok: false, name: info.name, target: "frontend", diagnostics: validation.diagnostics, warnings: [] };
			var expected = request.revision || request.baseRevision || request.baseHash;
			var previous = info.file.isFile() ? String(FileUtils.readFileToString(info.file, "UTF-8")) : "";
			var oldRevision = previous ? sha256Hex(previous) : "";
			if (expected && String(expected) !== oldRevision) {
				return { ok: false, name: info.name, target: "frontend", revision: oldRevision,
					error: frontendBlockCodeError("BLOCK_CODE_REVISION_MISMATCH", "Frontend block changed since it was read.", "Call code-get again and retry with its revision."), warnings: [] };
			}
			var dry = request.dry === true || request.dryRun === true;
			var finalizeRequested = request.finalize === true || String(request.finalize || "") === "true";
			var finalized = false;
			if (!dry) {
				info.file.getParentFile().mkdirs();
				FileUtils.writeStringToFile(info.file, code.replace(/\s+$/g, "") + "\n", "UTF-8");
				if (finalizeRequested) finalized = finalizeFrontendBlockCode(info);
				invalidateBlockCatalogCaches();
			}
			var warnings = validation.diagnostics.filter(function (item) { return item.severity === "warning"; });
			var diagnostics = validation.diagnostics;
			if (finalized) {
				diagnostics = diagnostics.filter(function (item) {
					return item.code !== "FRONTEND_BLOCK_MOCK_ACTIVE" && item.code !== "FRONTEND_BLOCK_PLACEHOLDER_CODE";
				});
				warnings = diagnostics.filter(function (item) { return item.severity === "warning"; });
			}
			if (finalizeRequested && !dry && !finalized) {
				warnings.push({ severity: "warning", code: "FRONTEND_BLOCK_PARTIAL_FINALIZE",
					message: "The block also targets another runtime, so its shared mock marker was preserved.",
					hint: "Implement every target before removing mock:true from the canonical block contract." });
			}
			return { ok: true, name: info.name, block: info.name, target: "frontend", runtime: "browser", written: !dry,
				dry: dry, finalized: finalized, oldRevision: oldRevision,
				revision: sha256Hex(code.replace(/\s+$/g, "") + "\n"), codeFile: String(info.file.getAbsolutePath()), diagnostics: diagnostics, warnings: warnings };
		} catch (e) {
			return { ok: false, target: "frontend", error: frontendBlockCodeError(e.code || "FRONTEND_BLOCK_CODE_SET_FAILED", e.message || String(e), e.hint), warnings: [] };
		}
	}

	function frontendBlockCodePatchRequest(blocks, request) {
		var current = frontendBlockCodeGetRequest(blocks, request);
		if (!current.ok) return current;
		var expected = request.revision || request.baseRevision || request.baseHash;
		if (expected && String(expected) !== current.revision) {
			return { ok: false, name: current.name, target: "frontend", revision: current.revision,
				error: frontendBlockCodeError("BLOCK_CODE_REVISION_MISMATCH", "Frontend block changed since it was read.", "Call code-get again and regenerate the patch."), warnings: [] };
		}
		var code = request.code !== undefined && request.code !== null ? String(request.code)
			: applyRequestPatch(current.code, request).content;
		return frontendBlockCodeSetRequest(blocks, Object.assign({}, request, { code: code, revision: current.revision }));
	}

	function blockCodeSetRequest(blocks, request) {
		if (blockCodeTarget(request) === "frontend") return frontendBlockCodeSetRequest(blocks, request);
		try { return setProjectBlockCode(blocks, request.name || request.block, request); }
		catch (error) {
			var code=String(request.code || ""), name=String(request.name || request.block || ""), meta={};
			try { meta=extractFlowScriptBlockMeta(code).meta || {}; } catch (_badMeta) {}
			if (blockCodeRuntimeFromMeta(meta) !== "flow") throw error;
			var proposal=flowCodeService().flowCodeProposal(blocks,Object.assign({},request,{blockMode:true,correctingBlock:name,
				declaredProperties:meta.properties || meta.props || {},blockContract:{props:meta.properties || meta.props || {},outputs:meta.outputs || {}}}),code,null,flowCodeServiceEnv());
			if(!proposal)throw error;
			return {ok:false,name:name,code:code,proposedPatch:proposal,error:{code:String(error.code || "BLOCK_CODE_SET_FAILED"),
				message:String(error.message || error),hint:String(error.hint || "Review the proposed edits, then resend code-set."),details:error.details},warnings:[]};
		}
	}

	function blockCodeCheckRequest(blocks, request) {
		if (blockCodeTarget(request) === "frontend") return frontendBlockCodeCheckRequest(blocks, request);
		return { ok: false, error: frontendBlockCodeError("BLOCK_CHECK_TARGET_REQUIRED", "Block code-check currently requires target:\"frontend\".",
			"Backend FlowScript blocks are validated by code-set dry:true or by an executable Flow."), warnings: [] };
	}

	function flowCodeRgExtract(code, matcher, context, limit) {
		return flowCodeService().flowCodeRgExtract(code, matcher, context, limit, flowCodeServiceEnv());
	}

	function codeRgMatcher(request, toolName) {
		return flowCodeService().codeRgMatcher(request, toolName, flowCodeServiceEnv());
	}

	function flowCodeRgMatcher(request) {
		return flowCodeService().flowCodeRgMatcher(request, flowCodeServiceEnv());
	}

	function flowCodeRgRequest(blocks, request) {
		return flowCodeService().flowCodeRgRequest(blocks, request, flowCodeServiceEnv());
	}

	function blockCodeRgTargets(blocks, request) {
		return flowCodeService().blockCodeRgTargets(blocks, request, flowCodeServiceEnv());
	}

	function blockCodeRgRequest(blocks, request) {
		return flowCodeService().blockCodeRgRequest(blocks, request, flowCodeServiceEnv());
	}

	function flowCodeCompileRequest(blocks, request, fallbackName) {
		return flowCodeService().flowCodeCompileRequest(blocks, request, fallbackName, flowCodeServiceEnv());
	}

	function flowCodeCheckRequest(blocks, request) {
		// The MCP runtime calls this capability directly, without engineCall.
		return withReadOnlyMemo(function () {
			return flowCodeService().flowCodeCheckRequest(blocks, request, flowCodeServiceEnv());
		});
	}

	function flowCodeRunRequest(blocks, request) {
		return flowCodeService().flowCodeRunRequest(blocks, request, flowCodeServiceEnv());
	}

	function flowCodeAnalyzeRequest(blocks, request) {
		return flowCodeService().flowCodeAnalyzeRequest(blocks, request, flowCodeServiceEnv());
	}

	function flowCodePromoteRequest(blocks, request) {
		return flowCodeService().flowCodePromoteRequest(blocks, request, flowCodeServiceEnv());
	}

	function blockCodeApi() {
		return {
			get: blockCodeGetRequest,
			set: blockCodeSetRequest,
			check: blockCodeCheckRequest,
			patch: blockCodePatchRequest,
			rg: blockCodeRgRequest
		};
	}

	function flowCodeApi() {
		return {
			get: flowCodeGetRequest,
			status: flowCodeStatusRequest,
			discard: flowCodeDiscardRequest,
			set: flowCodeSetRequest,
			patch: flowCodePatchRequest,
			check: flowCodeCheckRequest,
			rg: flowCodeRgRequest,
			run: flowCodeRunRequest,
			analyze: flowCodeAnalyzeRequest,
			promote: flowCodePromoteRequest
		};
	}

	function flowSourceService() {
		return loadEngineModule("flow-source-service.js");
	}

	function flowSourceServiceEnv() {
		return {
			nativeFlowMetadata: nativeFlowMetadata,
			FileUtils: FileUtils,
			sourceFromDefinition: sourceFromDefinition,
			normalizeFlowScriptFunctionSyntax: normalizeFlowScriptFunctionSyntax,
			sourceFromFlowScript: sourceFromFlowScript,
			loadBlocks: loadBlocks,
			projectDir: projectDir,
			getProjectFlow: getProjectFlow,
			parseSource: parseSource,
			analyzeFlowSource: analyzeFlowSource,
			projectFlowStorage: projectFlowStorage,
			writeProjectFlowCodeCanonical: writeProjectFlowCodeCanonical,
			writeProjectFlowWorkingCopy: writeProjectFlowWorkingCopy
		};
	}

	function sourceForWriteRequest(args, fallback) {
		return flowSourceService().sourceForWriteRequest(args, fallback, flowSourceServiceEnv());
	}

	function isFlowScriptSource(source) {
		return flowSourceService().isFlowScriptSource(source, flowSourceServiceEnv());
	}

	function sourceForMaybeFlowScript(blocks, args, source) {
		return flowSourceService().sourceForMaybeFlowScript(blocks, args, source, flowSourceServiceEnv());
	}

	function projectFlowSourceIfAvailable(blocks, args) {
		return flowSourceService().projectFlowSourceIfAvailable(blocks, args, flowSourceServiceEnv());
	}

	function setProjectFlow(blocks, name, source, args) {
		return flowSourceService().setProjectFlow(blocks, name, source, args, flowSourceServiceEnv());
	}

	function sourceForFlowRequest(args, blocks) {
		return flowSourceService().sourceForFlowRequest(args, blocks, flowSourceServiceEnv());
	}

	// Only read-only projections can recover a model from a missing block; a sound Flow keeps the ordinary path.
	function sourceForFlowDescription(request, blocks) {
		try {
			return sourceForFlowRequest(request, blocks);
		} catch (error) {
			var name = request.name || request.flowName;
			var code = String(request.flowSource || "");
			if (name && !code.trim()) {
				var saved = flowRepositoryService().readProjectFlowCode(name, request, flowRepositoryEnv());
				code = saved ? saved.code : "";
			}
			if (!isFlowScriptSource(code)) throw error;
			try {
				return sourceFromFlowScript(blocks, name || "Flow", code, true).source;
			} catch (ignored) {
				throw error;
			}
		}
	}

	function outputSchemaForFlowSource(flowSource) {
		return flowSourceService().outputSchemaForFlowSource(flowSource, flowSourceServiceEnv());
	}

	function objectSchema(schema) {
		return schemaUtils().object(schema, schemaUtilsEnv());
	}

	function flowOutputSchema(name) {
		if (executionState().generatedSchemaCapture) executionState().generatedSchemaCapture.safe = false;
		var flow = getProjectFlow(name, loadBlocks());
		var definition = parseSource(flow.source);
		return objectSchema(declaredOutputSchema(definition) || readResultSchema({ flowName: name }, definition) || {});
	}

	function outputPathsForFlow(name) {
		return schemaPaths(flowOutputSchema(name), "");
	}

	function currentProjectName(request) {
		request = request || {};
		if (request.project) {
			return String(request.project);
		}
		if (request.context && request.context.project) {
			return String(request.context.project);
		}
		if (request.flowQName) {
			return String(request.flowQName).split(".")[0];
		}
		return "";
	}

	// A descriptor is shared by name lookup and reference discovery. Like the
	// directory fingerprints, this snapshot lives only for a read-only operation.
	// A later request, a runtime execution or a mutation always checks disk again.
	function projectDescriptorSource(root) {
		var memo = callFingerprints.get();
		var key = "project-descriptor:" + String(root.getAbsolutePath());
		if (memo && memo.containsKey(key)) {
			var known = memo.get(key);
			return known == null ? null : String(known);
		}
		var descriptor = new File(root, "c8oProject.yaml");
		var source = descriptor.isFile() ? String(FileUtils.readFileToString(descriptor, "UTF-8")) : null;
		if (memo) memo.put(key, source);
		return source;
	}

	function projectNameForRoot(root) {
		if (!root) {
			return "";
		}
		root = new File(root);
		try {
			var source = projectDescriptorSource(root);
			if (source !== null) {
				var match = source.match(/^\s*\u2193([A-Za-z0-9_.-]+)\s+\[core\.Project\]\s*:/m);
				if (match) {
					return String(match[1]);
				}
			}
		} catch (e) {
		}
		var current = projectDir();
		var requested = currentProjectName(currentActiveRequest());
		if (requested && current && canonicalPath(root) === canonicalPath(current)) {
			return requested;
		}
		return String(root.getName() || "");
	}

	function requestableService() {
		return loadEngineModule("requestable-service.js");
	}

	function requestableServiceEnv() {
		return {
			outputSchemaRequest: outputSchemaRequest,
			File: File,
			mergeSchema: mergeSchema,
			projectDir: projectDir,
			withProjectDir: withProjectDir,
			loadBlocks: loadBlocks,
			parseSource: parseSource,
			sourceForFlowRequest: sourceForFlowRequest,
			declaredOutputSchema: declaredOutputSchema,
			readResultSchema: readResultSchema,
			objectSchema: objectSchema,
			readObjectPath: readObjectPath,
			unwrapDocumentSchema: unwrapDocumentSchema,
			inferSchema: inferSchema,
			schemaPaths: schemaPaths,
			schemaArrayPaths: schemaArrayPaths,
			schemaLeafEntries: schemaLeafEntries,
			objectPathParts: objectPathParts,
			flowScriptPath: scopePathUtils().flowScriptPath,
			currentProjectName: currentProjectName,
			projectNameForRoot: projectNameForRoot,
			flowCodeError: flowCodeError,
			raise: raise,
			// The inputs of the header of a FlowScript source (declared config, nothing is run); null for another source.
			flowDeclaredInputs: function (name, flowSource) {
				return isFlowScriptSource(flowSource)
					? syncProjectFlowInputsRequest({ name: name, flowSource: flowSource, metadataOnly: true }).inputDefinitions : null;
			},
			context: typeof context === "undefined" ? null : context
		};
	}

	// What a page knows of the result of a requestable it calls: its schema when one is known and, for a Flow, its
	// name, whether a path of its result is known and where its schema comes from (origin: "declared" by the header,
	// "learned" from a run, or read from the "code" only). The result of a Flow is learned when a developer runs it in
	// the Studio; until then the pickers list what the code tells, or nothing, and say what to do.
	function frontendCallResult(requestable, projectName, projectRoot) {
		var response = requestableSchemaRequest({
			requestable: requestable,
			project: projectName,
			projectDir: projectRoot ? String(projectRoot.getAbsolutePath()) : ""
		});
		var out = { schema: response && response.ok === true && response.schema ? response.schema : null };
		if (response && response.target && response.target.kind === "flow") {
			out.flow = String(response.target.name);
			out.known = !!out.schema && schemaScore(out.schema) > 0;
			out.origin = String(response.schemaOrigin || "code");
		}
		return out;
	}

	// What the pickers tell of the result of the Flow a call names: where its paths come from ("unknown" when none is
	// known) and, while no run told them, what to do. Paths read from the code only are listed, under that sentence.
	function frontendCallResultNote(result) {
		var note = { flow: result.flow, origin: result.known ? result.origin : "unknown" };
		if (note.origin === "unknown") {
			note.hint = "No result schema is known for the Flow " + result.flow +
				" yet: run it once in the Execution tab, then open this picker again.";
		} else if (note.origin === "code") {
			note.hint = "The result of the Flow " + result.flow +
				" is read from its code only: run it once in the Execution tab to get its real paths.";
		}
		return note;
	}

	// The fields of one item of the list a page reads in the result of a call (".Countries#marker" and its path).
	// The entries under a branch of the configuration of the project and of the projects it references, the closest first
	function configBranches(path) {
		var env = projectConfigEnv(), service = projectConfigService();
		return service.parentConfigs(env).list.map(function (parent) { return parent.config; })
			.concat(service.projectConfig({}, loadProjectEngineDefinition(), env)).map(function (config) { return service.pathValue(config, path); })
			.filter(function (branch) { return branch && typeof branch === "object" && !Array.isArray(branch); }).reverse();
	}

	function configNames(path) {
		return configBranches(path).reduce(function (names, branch) { return names.concat(Object.keys(branch)); }, []);
	}

	function configEntry(path, name) {
		return configBranches(path).filter(function (branch) { return Object.prototype.hasOwnProperty.call(branch, name); }).map(function (branch) { return branch[name]; })[0] || null;
	}

	function originalProject(name) {
		try {
			var app = Packages.com.twinsoft.convertigo.engine.Engine.theApp;
			return name && app && app.databaseObjectsManager ? app.databaseObjectsManager.getOriginalProjectByName(String(name), false) : null;
		} catch (standalone) {
			return null;
		}
	}

	// The databases of the FullSync connectors of the project: what a FullSync action of a page may name. Null without any.
	function fullSyncDatabases() {
		var project = originalProject(currentProjectName({}) || projectNameForRoot(projectDir())), names = [];
		for (var connectors = project && project.getConnectorsList().iterator(); connectors && connectors.hasNext();) {
			var connector = connectors.next();
			if (String(connector.getClass().getName()) === "com.twinsoft.convertigo.beans.connectors.FullSyncConnector") names.push(String(connector.getDatabaseName()));
		}
		return names.length ? names : null;
	}

	// The schemas the bindings of one page (root) of a described document read: what the actions write in its States, what
	// its iterations give. Two pages may name an iteration alike. shared keeps the schemas of the actions of the document,
	// and its results those of the requestables already read.
	function bindingItemContext(document, root, request, shared) {
		shared.actionSchemas = shared.actionSchemas || frontendBindingActionSchemas(document, request, projectDir(), shared.results);
		return frontendCatalogService().bindingSchemaContext(root
			? { tree: root, model: { clientActions: document.model.clientActions } } : document, shared.actionSchemas);
	}

	// The fields of the items of a bound list. context (bindingItemContext) knows the States and iterations of the page.
	function resultItemFields(value, context, results) {
		if (context) return (frontendCatalogService().bindingItemPaths(value, [], context, frontendBindingEnv(), false) || []).map(function (entry) { return entry.path; });
		var actionId = String(value.source.actionId), service = frontendCatalogService(), schemas = {};
		var requestable = actionId.split("#")[0], key = "=" + flowTreeService().callTargetKey(requestable, projectNameForRoot(projectDir()) || currentProjectName({}));
		var result = results && Object.prototype.hasOwnProperty.call(results, key) ? results[key] : requestableResultSchema(requestable, {});
		if (results) results[key] = result;
		schemas[actionId] = result && result.schema;
		var paths = schemas[actionId] && service.bindingItemPaths(value, [], service.bindingSchemaContext({}, schemas), frontendBindingEnv(), false);
		return (paths || []).map(function (entry) { return entry.path; });
	}

	function requestableResultSchema(requestable, request) {
		var root = projectDir();
		return frontendCallResult(requestable, currentProjectName(request || {}) || projectNameForRoot(root), root);
	}

	function requestableFlowDiagnostics(target, request) {
		var current = currentProjectName(request) || projectNameForRoot(projectDir());
		// The tree fingerprint tracks saved Flow sources and requestable revisions of its own project.
		if (!projectDir() || target.project !== current) return [];
		var source = flowRepositoryService().readProjectFlowCode(target.name, {}, flowRepositoryEnv());
		if (!source) return [];
		var blocks = loadBlocks();
		var definition = sourceFromFlowScript(blocks, target.name, source.code).definition;
		return flowScriptValidationService().listPageDiagnostics(definition, blocksWithFlowHelpers(blocks, definition), listPageEnv());
	}

	function requestableOutputSchema(target) {
		return requestableService().outputSchema(target, requestableServiceEnv());
	}

	function requestableInputContract(target, request) {
		request = Object.assign({}, request || currentActiveRequest() || {});
		if (!currentProjectName(request)) {
			request.project = projectNameForRoot(projectDir());
		}
		return requestableService().inputContract(request, target, requestableServiceEnv());
	}

	function requestableTargetUnknown(target, request) {
		request = Object.assign({}, request || currentActiveRequest() || {});
		if (!currentProjectName(request)) {
			request.project = projectNameForRoot(projectDir());
		}
		return requestableService().targetUnknown(request, target, requestableServiceEnv()) === true;
	}

	function requestableTargetQName(target) {
		return requestableService().targetQName(target);
	}

	function requestableTargetPublic(target, currentProject) {
		return requestableService().targetPublic(target, currentProject);
	}

	function requestableListRequest(request) {
		return requestableService().list(request, requestableServiceEnv());
	}

	function requestableSchemaRequest(request) {
		return requestableService().schema(request, requestableServiceEnv());
	}

	function requestableApi() {
		return {
			list: requestableListRequest,
			schema: requestableSchemaRequest
		};
	}

	function requestableSampleOutput(target, input) {
		return requestableService().sampleOutput(target, input, requestableServiceEnv());
	}

	function blockName(node) {
		return node.block || node.type || "";
	}

	function blockCatalog(block) {
		return block && typeof block.catalog === "function" ? block.catalog() : {};
	}

	// The catalog of a block for code that only reads it (analysis, checks, execution): computed once per block object instead
	// of a deep copy per node and per property. A reloaded block is a new object.
	function blockCatalogContextKey() {
		// Core placeholder objects can be reused by two projects in one realm.
		// Their trait composition and in-memory authoring drafts belong to the caller (those of the Flows excepted).
		return String(projectDir() || "") + "\n" + catalogSourceDraftsFingerprint();
	}

	function readOnlyBlockCatalog(block) {
		if (!block || typeof block.catalog !== "function") {
			return {};
		}
		var key = blockCatalogContextKey();
		var entry = block.__readOnlyCatalog;
		if (!entry || entry.key !== key) {
			entry = { key: key, value: block.catalog() };
			// A nested run can visit another project in the same realm. Published blocks are frozen.
			// Keep their original catalog immutable; the child gets its own resolved view.
			if (Object.isFrozen(block)) return flowExecutionSnapshotService().freeze(entry.value);
			Object.defineProperty(block, "__readOnlyCatalog", { value: entry, enumerable: false, configurable: true });
		}
		return entry.value;
	}

	function graphBlockStackLabel(stack) {
		return (stack || []).map(function (name) {
			return String(name || "");
		}).filter(function (name) {
			return name !== "";
		}).join(" -> ");
	}

	function fragmentNameForNode(node) {
		var props = nodeProps(node);
		return String(props.fragment || props.name || props.ref || "").trim();
	}

	function expandNodeSlotNames(blocks, node) {
		var names = [];
		var catalog = readOnlyBlockCatalog(blocks && blocks[blockName(node)]);
		slotDefinitions(catalog).forEach(function (definition) {
			addUnique(names, definition.name);
			(definition.aliases || []).forEach(function (alias) {
				addUnique(names, alias);
			});
		});
		["nodes", "do", "then", "else", "catch", "finally"].forEach(function (name) {
			addUnique(names, name);
		});
		return names;
	}

	function expandFragmentNodes(blocks, nodes, stack, options) {
		stack = stack || [];
		options = options || {};
		return (nodes || []).map(function (sourceNode) {
			var node = normalizeTree(sourceNode || {});
			if (blockName(node) === "fragment.use") {
				var fragmentName = fragmentNameForNode(node);
				// shown so that its author can choose the fragment; the run refuses it
				if (!fragmentName && options.authoring === true) return node;
				if (!fragmentName) {
					raise("MISSING_FRAGMENT_NAME", "fragment.use requires a fragment name.", node);
				}
				var fragmentKey = "fragment:" + fragmentName;
				if (stack.indexOf(fragmentKey) !== -1) {
					raise("RECURSIVE_FRAGMENT", "Recursive Flow fragment: " + stack.concat([fragmentKey]).join(" -> "), node);
				}
				var fragment = readFragment(fragmentName);
				node.__fragment = {
					name: fragment.name,
					file: fragment.file
				};
				node.nodes = expandFragmentNodes(blocks, fragment.definition.nodes || [], stack.concat([fragmentKey]), options);
				return node;
			}
			var block = blocks && blocks[blockName(node)];
			if (options.expandGraphBlocks === true && block && block.__graphDefinition) {
				var blockKey = "block:" + block.name;
				if (stack.indexOf(blockKey) !== -1) {
					raise("RECURSIVE_GRAPH_BLOCK", "Recursive composite Flow block: " + stack.concat([blockKey]).join(" -> "), node);
				}
				node.__graphBlock = {
					name: block.name,
					file: String(block.__flowImplementationFile || block.__flowFile || "")
				};
				node.nodes = expandFragmentNodes(blocks, block.__graphDefinition.nodes || [], stack.concat([blockKey]), options);
				return node;
			}
			expandNodeSlotNames(blocks, node).forEach(function (slotName) {
				if (node[slotName] && Object.prototype.toString.call(node[slotName]) === "[object Array]") {
					node[slotName] = expandFragmentNodes(blocks, node[slotName], stack, options);
				}
			});
			return node;
		});
	}

	function expandFlowDefinition(blocks, definition, options) {
		var out = normalizeTree(definition || {});
		out.nodes = expandFragmentNodes(blocks, out.nodes || [], [], options);
		return out;
	}

	function safeIconName(name) {
		return String(name || "").replace(/[^A-Za-z0-9_.-]/g, "_");
	}

	// Property definitions are shared by every node of the same shape, as a class is
	// shared by its instances: a node info only carries a content-derived definitionRef
	// and its own values. Each distinct entry (JSON string) is published once in the
	// Convertigo shared server map, read by every engine scope and by the Studio proxy
	// objects. Convertigo versions whose FlowVirtualObject cannot resolve a ref keep
	// receiving inline definitions.
	var SHARED_VIRTUAL_DEFINITIONS_KEY = "flow.virtualDefinitions";
	// Type-level fields: the property contract and the block icon.
	var DETACHED_DEFINITION_KEYS = ["propertyDefinitions", "propertyOrder", "propertyDefaults",
		"icon", "iconify", "iconUrl", "iconSvg", "iconFile", "iconFile16", "iconFile32"];
	var VIRTUAL_DEFINITION_MEMO_LIMIT = 20000;



	var virtualDefinitionsResolvable;

	function virtualDefinitionsRegistry() {
		if (virtualDefinitionsResolvable === undefined) {
			var resolver = null;
			try {
				resolver = Packages.com.twinsoft.convertigo.beans.flow.FlowVirtualObject.resolveSharedDefinitions;
			} catch (e) {
				resolver = null;
			}
			virtualDefinitionsResolvable = typeof resolver === "function";
		}
		return virtualDefinitionsResolvable ? sharedServerJavaMap(SHARED_VIRTUAL_DEFINITIONS_KEY, null) : null;
	}

	function detachVirtualDefinitions(info, definitionsJson) {
		if (!info || typeof info !== "object" || !info.propertyDefinitions || info.definitionRef) {
			return info;
		}
		var registry = virtualDefinitionsRegistry();
		if (!registry) {
			return info;
		}
		var parts = [];
		DETACHED_DEFINITION_KEYS.forEach(function (key) {
			if (info[key] === undefined || info[key] === null) {
				return;
			}
			var json = key === "propertyDefinitions" && typeof definitionsJson === "string"
				? definitionsJson
				: JSON.stringify(normalizeTree(info[key]));
			parts.push(JSON.stringify(key) + ":" + json);
		});
		var entry = "{" + parts.join(",") + "}";
		var ref = executionState().virtualDefinitionRefs[entry];
		if (!ref) {
			if (executionState().virtualDefinitionCount >= VIRTUAL_DEFINITION_MEMO_LIMIT) {
				executionState().virtualDefinitionRefs = {};
				executionState().virtualDefinitionEntries = {};
				executionState().virtualDefinitionCount = 0;
			}
			ref = "vd-" + sha256Hex(entry).substring(0, 32);
			executionState().virtualDefinitionRefs[entry] = ref;
			executionState().virtualDefinitionEntries[ref] = entry;
			executionState().virtualDefinitionCount++;
			registry.putIfAbsent(ref, entry);
		} else if (!registry.containsKey(ref)) {
			registry.putIfAbsent(ref, entry);
		}
		DETACHED_DEFINITION_KEYS.forEach(function (key) {
			delete info[key];
		});
		info.definitionRef = ref;
		return info;
	}

	function resolveVirtualDefinitions(info) {
		if (!info || typeof info !== "object" || !info.definitionRef) {
			return info;
		}
		var ref = String(info.definitionRef);
		var json = executionState().virtualDefinitionEntries[ref];
		if (!json) {
			var registry = virtualDefinitionsRegistry();
			var registered = registry ? registry.get(ref) : null;
			json = registered === null || registered === undefined ? "" : String(registered);
		}
		if (!json) {
			return info;
		}
		var entry = JSON.parse(json);
		Object.keys(entry).forEach(function (key) {
			if (info[key] === undefined) {
				info[key] = entry[key];
			}
		});
		return info;
	}

	// Registered entries are immutable and content-addressed: other scopes may still
	// reference them, so only this scope's memo is dropped.
	function clearVirtualDefinitions() {
		executionState().virtualDefinitionRefs = {};
		executionState().virtualDefinitionEntries = {};
		executionState().virtualDefinitionCount = 0;
	}

	function sha256Hex(text) {
		try {
			var digest = MessageDigest.getInstance("SHA-256")
				.digest(new JavaString(String(text || "")).getBytes("UTF-8"));
			var out = "";
			for (var i = 0; i < digest.length; i++) {
				var value = digest[i];
				if (value < 0) {
					value += 256;
				}
				var hex = value.toString(16);
				out += hex.length === 1 ? "0" + hex : hex;
			}
			return out;
		} catch (e) {
			return safeIconName(text).substring(0, 64) || "icon";
		}
	}

	function sha256FileHex(file) {
		var digest = MessageDigest.getInstance("SHA-256")
			.digest(FileUtils.readFileToByteArray(file));
		var out = "";
		for (var i = 0; i < digest.length; i++) {
			var value = digest[i];
			if (value < 0) {
				value += 256;
			}
			var hex = value.toString(16);
			out += hex.length === 1 ? "0" + hex : hex;
		}
		return out;
	}

	function iconService() {
		if (sharedRuntime) return loadEngineModule("icon-service.js");
		if (!iconServiceModule) {
			iconServiceModule = loadEngineModule("icon-service.js");
		}
		return iconServiceModule;
	}

	function sharedIconCacheRoot() {
		// Without the Convertigo Engine class (standalone Rhino) the static field is a
		// JavaPackage whose toString() would become a directory under the cwd.
		var workspace = Packages.com.twinsoft.convertigo.engine.Engine.USER_WORKSPACE_PATH;
		return typeof workspace === "string" || workspace instanceof Packages.java.lang.String
			? new File(String(workspace), "cache/flow-icons-v2")
			: new File(Packages.java.lang.System.getProperty("java.io.tmpdir"), "convertigo-flow-cache/flow-icons-v2");
	}

	// The Eclipse Studio draws the tree with PNG icons; the web Studio (a server, the Electron Studio) shows the SVG.
	var ICONS_RASTERIZED = (function () {
		try {
			return Packages.com.twinsoft.convertigo.engine.Engine.isStudioMode() === true;
		} catch (standalone) {
			return false;
		}
	}());

	function iconServiceEnv() {
		return {
			rasterize: ICONS_RASTERIZED,
			sourcePaths: sourcePaths(),
			File: File,
			Arrays: Arrays,
			FileUtils: FileUtils,
			Base64: Base64,
			canonicalPath: canonicalPath,
			engineDir: engineDir,
			projectDir: projectDir,
			sharedIconCacheRoot: sharedIconCacheRoot(),
			iconReferenceRoots: function () {
				return referencedProjectRoots(sourcePaths().path("icons"));
			},
			sha256Hex: sha256Hex
		};
	}

	function resolveBlockIcon(block, descriptor) {
		return iconService().resolveBlockIcon(block, descriptor, iconServiceEnv());
	}

	function iconCatalogRequest(request) {
		var env = iconServiceEnv();
		env.ioniconsDir = function () { return new File(frontendSvelteResourceRoot(request), "node_modules/ionicons/dist/svg"); };
		return iconService().iconCatalogRequest(request, env);
	}

	var allocationMemoryBean = null;
	function threadAllocatedBytes() {
		try {
			if (allocationMemoryBean === null) {
				allocationMemoryBean = Packages.java.lang.management.ManagementFactory.getThreadMXBean();
				if (!allocationMemoryBean.isThreadAllocatedMemorySupported()) allocationMemoryBean = false;
				else if (!allocationMemoryBean.isThreadAllocatedMemoryEnabled()) allocationMemoryBean.setThreadAllocatedMemoryEnabled(true);
			}
			return allocationMemoryBean ? Number(allocationMemoryBean.getThreadAllocatedBytes(Packages.java.lang.Thread.currentThread().getId())) : null;
		} catch (_unsupportedAllocationCounter) { allocationMemoryBean = false; return null; }
	}
	function flowRuntimeService() {
		if (!flowRuntimeServiceModule) {
			flowRuntimeServiceModule = loadEngineModule("flow-runtime-service.js");
		}
		return flowRuntimeServiceModule;
	}

	function flowExecutionSnapshotService() {
		return loadEngineModule("flow-execution-snapshot-service.js");
	}

	function flowRuntimeServiceEnv() {
		return sharedRuntime ? sharedRuntime.prepare("env:flowRuntimeServiceEnv", create_flowRuntimeServiceEnv) : create_flowRuntimeServiceEnv();
	}

	function create_flowRuntimeServiceEnv() {
		if (flowRuntimeServiceEnvInstance) {
			return flowRuntimeServiceEnvInstance;
		}
		flowRuntimeServiceEnvInstance = {
			sharedRuntime: sharedRuntime,
			createPreparedNodeRegistry: function () {
				var entries = new ConcurrentHashMap();
				return { get: function (node) { return entries.get(node); },
					set: function (node, prepared) { entries.putIfAbsent(node, prepared); } };
			},
			nativePropertyContract: nativePropertyContract,
			projectPackages: projectPackages,
			schemaContract: schemaContract(),
			typedScopeContract: loadEngineModule("typed-scope-contract.js"),
			typeConversion: loadEngineModule("type-conversion.js"),
			compileSymbols: compileConfigSymbols,
			nodeOutputPath: nodeOutputPath,
			File: File,
			blockName: blockName,
			passedOver: flowNodeUtils().passedOver,
			nodeProps: nodeProps,
			raise: raise,
			nodePath: nodePath,
			normalizeTree: normalizeTree,
			parseYamlSource: parseYamlSource,
			expandFlowDefinition: expandFlowDefinition,
			blocksWithFlowHelpers: blocksWithFlowHelpers,
			materializeFlowScriptBlock: materializeFlowScriptBlock,
			renderFlowScript: renderFlowScript,
			parseSource: parseSource,
			sourceForFlowRequest: sourceForFlowRequest,
			sha256Hex: sha256Hex,
			readRuntimeBoundedCache: readRuntimeBoundedMapCache,
			writeRuntimeBoundedCache: writeRuntimeBoundedMapCache,
			flowPlanCache: runtimeState.caches.flowPlans,
			readRunPlanHead: readRunPlanHead,
			writeRunPlanHead: writeRunPlanHead,
			flowPlanCompilerFingerprint: flowPlanCompilerFingerprint,
			flowSnapshotService: flowExecutionSnapshotService(),
			sharedMetadataSnapshot: sharedMetadataSnapshot,
			flowSnapshotStats: runtimeState.flowSnapshotStats,
			providerDebugging: providerDebugging,
			blockDebugSignal: blockDebugSignal,
			beforeDebugBlock: beforeDebugBlock,
			debugPlan: debugPlan,
			debugBlock: debugBlock,
			sourceForWriteRequest: sourceForWriteRequest,
			loadProjectEngineDefinition: loadProjectEngineDefinition,
			runtimeHandles: runtimeHandleApi(),
			learnResultSchema: learnResultSchema,
			schemaSummary: schemaSummary,
			snapshot: snapshot,
			canonicalPath: canonicalPath,
			engineDir: engineDir,
			projectDir: projectDir,
			currentProjectName: currentProjectName,
			intOption: intOption,
			configMutate: configMutateRequest,
			schemaAdopt: schemaAdoptRequest,
			requestPrincipal: requestPrincipalRequest,
			effectiveConfig: runtimeEffectiveConfig,
			readScopePath: readScopePath,
			readObjectPath: readObjectPath,
			writeScopePath: writeScopePath,
			compileWriteScopePath: compileWriteScopePath,
			destinationContract: destinationContract(),
			evaluateExpression: evaluateExpression,
			compileExpression: compileExpression,
			compileTemplateTree: compileTemplateTree,
			literalValue: literalValue,
			renderTemplate: renderTemplate,
			renderTemplateTree: renderTemplateTree,
			inputValue: inputValue,
			safeFilePart: safeFilePart,
			loadFlowLibrary: loadFlowLibrary,
			cacheInfoRequest: cacheInfoRequest,
			clearRuntimeCaches: clearRuntimeCaches,
			withProjectDir: withProjectDir,
			withActiveRequest: withActiveRequest,
			analyzeFlowSource: analyzeFlowSource,
			loadBlocks: loadBlocks,
			contextForFlowRequest: contextForFlowRequest,
			searchFlowRequest: searchFlowRequest,
			describeTreeRequest: describeTreeRequest,
			applyMutationRequest: applyMutationRequest,
			authoringTreeRequest: authoringTreeRequest,
			authoringContractRequest: authoringContractRequest,
			withReadOnlyMemo: withReadOnlyMemo,
			authoringPaletteRequest: authoringPaletteRequest,
			authoringMutateRequest: authoringMutateRequest,
			contextMenuRequest: contextMenuRequest,
			contextActionRequest: contextActionRequest,
			outputSchemaRequest: outputSchemaRequest,
			nodeOutputSchemaRequest: nodeOutputSchemaRequest,
			readOutputSchema: readOutputSchema,
			learnOutputSchema: learnOutputSchema,
			flowNameFor: flowNameFor,
			resetSchemaRequest: resetSchemaRequest,
			resources: resourceApi(),
			notifySourceMutation: notifySourceMutation,
			mergedContext: mergedContext,
			catalogDefinition: catalogDefinition,
			blockCatalog: readOnlyBlockCatalog,
			getBlockSource: getBlockSource,
			createProjectBlock: createProjectBlock,
			duplicateProjectBlock: duplicateProjectBlock,
			editProjectBlock: editProjectBlock,
			setProjectBlockCode: setProjectBlockCode,
			blockCode: blockCodeApi(),
			typeList: typeList,
			loadTypes: loadTypes,
			getTypeSource: getTypeSource,
			createProjectType: createProjectType,
			listProjectFlows: listProjectFlows,
			getProjectFlow: getProjectFlow,
			setProjectFlow: setProjectFlow,
			flowScriptGetRequest: flowScriptGetRequest,
			flowScriptValidateRequest: flowScriptValidateRequest,
			flowScriptPatchRequest: flowScriptPatchRequest,
			flowCode: flowCodeApi(),
			requestables: requestableApi(),
			throwFlowError: throwFlowError,
			httpResponseRun: function (request, invocation) { return loadEngineModule("http-flow-failure.js").requestableRun(request, invocation); },
			createRowsPlan: createRowsPlan,
			createRowsCursor: createRowsCursor,
			rowsCursorNext: rowsCursorNext,
			closeRuntimeHandle: closeRuntimeHandle,
			openEmitSink: openEmitSink,
			// threads for the lanes of a parallel loop: only the shared runtime routes the bindings of a lane to its own frame
			openLanes: function (count, body) {
				return sharedRuntime && typeof sharedRuntime.openLanes === "function" ? sharedRuntime.openLanes(count, body) : null;
			},
			resultWithRows: resultWithRows,
			currentConvertigoContext: function () {
				return typeof context === "undefined" ? null : context;
			},
			tryDirectRequestable: tryDirectRequestable,
			nanoTime: function () { return Number(JavaSystem.nanoTime()); },
			allocationTrace: function () { return executionState().allocationProfiler; },
			threadAllocatedBytes: threadAllocatedBytes
		};
		return flowRuntimeServiceEnvInstance;
	}

	function executeNode(ctx, node) {
		return flowRuntimeService().executeNode(ctx, node, flowRuntimeServiceEnv());
	}

	function callBlock(ctx, name, props, options) {
		return flowRuntimeService().callBlock(ctx, name, props, options, flowRuntimeServiceEnv());
	}

	function executeNodes(ctx, nodes) {
		return flowRuntimeService().executeNodes(ctx, nodes, flowRuntimeServiceEnv());
	}

	function runFlowRequest(request, blocks) {
		return flowRuntimeService().runFlowRequest(request, blocks, flowRuntimeServiceEnv());
	}

	function compileFlowPlan(request, blocks) {
		return flowRuntimeService().compileFlowPlan(request, blocks, flowRuntimeServiceEnv());
	}

	function createRunContext(request, definition, blocks, projectEngine, plan) {
		return flowRuntimeService().createRunContext(request, definition, blocks, projectEngine, plan, flowRuntimeServiceEnv());
	}

	function flowAnalysisService() {
		return loadEngineModule("flow-analysis-service.js");
	}

	function flowAnalysisServiceEnv() {
		return {
			createUniqueAdder: createUniqueAdder,
			templateSyntax: templateSyntax(),
			schemaContract: schemaContract(),
			destinationContract: destinationContract(),
			nodeEngineProperties: nodeEngineProperties,
			nodeOutputPath: nodeOutputPath,
			sourceAttributeNameCodec: sourceAttributeNameCodec,
			scopeNames: scopeNames,
			intOption: intOption,
			nodeProps: nodeProps,
			addUnique: addUnique,
			schemaPaths: schemaPaths,
			joinPath: joinPath,
			readOutputSchema: readOutputSchema,
			normalizeTree: normalizeTree,
			exactTemplateExpression: exactTemplateExpression,
			collectExpressionRefs: collectExpressionRefs,
			inferSchema: inferSchema,
			itemSchema: itemSchema,
			blockCatalog: readOnlyBlockCatalog,
			validateBlockDependencies: validateBlockDependencies,
			blockName: blockName,
			passedOver: flowNodeUtils().passedOver,
			nodePath: nodePath,
			raise: raise,
			outputPathsForFlow: outputPathsForFlow,
			flowOutputSchema: flowOutputSchema,
			currentProjectName: currentProjectName,
			mergeSchema: mergeSchema,
			requestableOutputSchema: requestableOutputSchema,
			observeAnalysisBlock: function (block) {
				if (executionState().generatedSchemaCapture && block && block.__flowOrigin !== "core" && block.__graphHooks &&
					(typeof block.__graphHooks.analyze === "function" || typeof block.__graphHooks.analyzeShallow === "function")) executionState().generatedSchemaCapture.safe = false;
			},
			schemaAtPath: schemaAtPath,
			collectScopeRefs: collectScopeRefs,
			collectTemplateRefs: collectTemplateRefs,
			declaredPropertyOutputSchema: declaredPropertyOutputSchema,
			declaredOutputSchema: declaredOutputSchema,
			schemaSummary: schemaSummary,
			expandFlowDefinition: expandFlowDefinition,
			blocksWithFlowHelpers: blocksWithFlowHelpers,
			parseSource: parseSource,
			sourceForFlowRequest: sourceForFlowRequest,
			objectSchema: objectSchema,
			assignSchemaAtPath: assignSchemaAtPath,
			loadProjectEngineDefinition: loadProjectEngineDefinition,
			effectiveConfig: effectiveConfig,
			hasSchemaContent: hasSchemaContent,
			activeSlots: activeSlots,
			canonicalFlowDefinition: canonicalFlowDefinition
		};
	}

	function createAnalysisContext(blocks, request, definition) {
		return flowAnalysisService().createAnalysisContext(blocks, request, definition, flowAnalysisServiceEnv());
	}

	function schemaForSchemasPath(schemas, path) {
		return flowAnalysisService().schemaForSchemasPath(schemas, path, flowAnalysisServiceEnv());
	}

	function validateBlockDependencies(ctx, name, node) {
		if (!readOnlyBlockCatalog(ctx.blocks[name]).requiresBlocks) return;
		loadEngineModule("block-dependencies.js").check(ctx, name, node, readOnlyBlockCatalog, raise);
	}

	function analyzeFlowSource(blocks, flowSource, request) {
		return flowAnalysisService().analyzeFlowSource(blocks, flowSource, request, flowAnalysisServiceEnv());
	}

	function analyzeFlowDefinition(blocks, definition, request) {
		return flowAnalysisService().analyzeFlowDefinition(blocks, definition, request, flowAnalysisServiceEnv());
	}

	function resultSchemaFromAnalysis(analysis) {
		return flowAnalysisService().resultSchemaFromAnalysis(analysis, flowAnalysisServiceEnv());
	}

	function contextForFlowRequest(blocks, request) {
		return flowAnalysisService().contextForFlowRequest(blocks, request, flowAnalysisServiceEnv());
	}

	function analysisByNodeId(analysis) {
		var map = {};
		(analysis && analysis.nodes || []).forEach(function (node) {
			if (node && node.id) {
				map[String(node.id)] = node;
			}
		});
		return map;
	}

	function flowTreeService() {
		return loadEngineModule("flow-tree-service.js");
	}

	function frontendCatalogService() {
		return loadEngineModule("frontend-catalog-service.js");
	}

	function frontendCatalogServiceEnv() {
		return {
			sources: sourceView(currentActiveRequest()),
			sourcePaths: sourcePaths(),
			projectRootFromFlowDir: flowProjectRootFromFlowDir,
			File: File,
			FileUtils: FileUtils,
			Arrays: Arrays,
			engineDir: engineDir,
			projectDir: projectDir,
			projectNameForRoot: projectNameForRoot,
			canonicalPath: canonicalPath,
			directoryFingerprint: directoryFingerprint,
			performanceDuration: frontendPerformanceDuration,
			nanoTime: function () { return JavaSystem.nanoTime(); },
			resourceRelativePath: resourceRelativePath,
			resolveBlockIcon: resolveBlockIcon,
			normalizeTree: normalizeTree,
			projectRootForName: loadedProjectRootForName,
			referencedProjectRoots: referencedProjectRoots,
			sourceForFile: sourceForFile,
			composeTraits: composeTraits,
			draftFilesUnder: function (baseDir) {
				return frontendDraftEntriesUnder(currentActiveRequest(), baseDir).map(function (entry) {
					return entry.file;
				});
			},
			sourceDraftsFingerprint: sourceDraftsFingerprint,
			raise: raise
		};
	}

	// The descriptors of a builder are read and parsed from each of its sources: a palette, a
	// tree or a mutation asked them on every call. They are kept while the project, the settings
	// and the fingerprint of what they are read from stay the same; each caller gets a copy.
	var FRONTEND_DESCRIPTORS_CACHE_SIZE = 16;
	var frontendDescriptorsCache = new java.util.concurrent.ConcurrentHashMap();
	var frontendDescriptorsStats = { hits: 0, misses: 0 };

	function frontendDescriptorsInfo() {
		return {
			name: "frontendDescriptors",
			size: Number(frontendDescriptorsCache.size()),
			hits: frontendDescriptorsStats.hits,
			misses: frontendDescriptorsStats.misses
		};
	}

	function frontendCachedDescriptors(kind, name, settings, load) {
		var key;
		try {
			var root = projectDir();
			// The descriptors read no page: the drafts of the routes are left out of their key, as of the catalog key of
			// the provider (frontendCatalogCacheKey), or each check of a page draft would read them all again.
			key = withActiveRequest(withoutRouteDrafts(currentActiveRequest()), function () {
				return [kind, name, root ? canonicalPath(root) : "", JSON.stringify(settings || {}),
					frontendCatalogService().descriptorsFingerprintForSettings(name, settings, frontendCatalogServiceEnv())].join("\n");
			});
		} catch (e) {
			return load();
		}
		var cached = frontendDescriptorsCache.get(key);
		if (cached !== null) {
			frontendDescriptorsStats.hits++;
			return JSON.parse(String(cached));
		}
		frontendDescriptorsStats.misses++;
		var result = load();
		if (frontendDescriptorsCache.size() >= FRONTEND_DESCRIPTORS_CACHE_SIZE) {
			frontendDescriptorsCache.clear();
		}
		frontendDescriptorsCache.put(key, JSON.stringify(result));
		return result;
	}

	function frontendBlocksForSettings(name, settings) {
		var result = frontendCachedDescriptors("blocks", name, settings, function () {
			return frontendCatalogService().frontendBlocksForSettings(name, settings, frontendCatalogServiceEnv());
		});
		frontendPerformanceMark("frontend.catalog.blocks");
		return result;
	}

	function frontendCreateDescriptorsForSettings(name, settings) {
		var result = frontendCachedDescriptors("create", name, settings, function () {
			return frontendCatalogService().frontendCreateDescriptorsForSettings(name, settings, frontendCatalogServiceEnv());
		});
		frontendPerformanceMark("frontend.catalog.createDescriptors");
		return result;
	}

	function frontendBlocksForConfig(config) {
		return frontendCatalogService().frontendBlocksForConfig(config, frontendCatalogServiceEnv());
	}

	function frontendCreateDescriptorsForConfig(config) {
		return frontendCatalogService().frontendCreateDescriptorsForConfig(config, frontendCatalogServiceEnv());
	}

	function projectEngineDefinitionForRequest(request) {
		request = request || {};
		if (request.engineSource !== undefined && request.engineSource !== null && String(request.engineSource).trim() !== "") {
			return parseYamlSource(request.engineSource, "version: 1\n");
		}
		try {
			return loadProjectEngineDefinition();
		} catch (e) {
			return {};
		}
	}

	function frontendCatalogFingerprintForRequest(request) {
		var startedAt = JavaSystem.nanoTime();
		try {
			var engine = projectEngineDefinitionForRequest(request);
			var fingerprint = frontendCatalogService().fingerprintForConfig(engine.config || {}, frontendCatalogServiceEnv());
			frontendPerformanceMark("frontend.catalog.fingerprint");
			return fingerprint;
		} catch (e) {
			frontendPerformanceMark("frontend.catalog.fingerprintError");
			return "";
		} finally {
			frontendPerformanceDuration("frontend.catalog.fingerprint.work", JavaSystem.nanoTime() - startedAt);
		}
	}

	function frontendModelFingerprintForRequest(request) {
		try {
			var engine = projectEngineDefinitionForRequest(request);
			var root = projectDir();
			if (!root) {
				return "";
			}
			return frontendCatalogService().frontbuilderSettings(engine.config || {}).map(function (entry) {
				var settings = entry.settings || {};
				var modelPath = String(settings.modelPath || "");
				if (!modelPath) {
					return entry.name + ":";
				}
				var file = new File(modelPath);
				if (!file.isAbsolute()) {
					file = new File(root, modelPath);
				}
				var sources = sourceView(request);
				var draft = sources.removed(file) ? null : sources.draft(file);
				var componentDir = new File(file.getParentFile(), "components");
				var sourceRoot = file.getParentFile();
				while (sourceRoot && String(sourceRoot.getName()) !== "src") {
					sourceRoot = sourceRoot.getParentFile();
				}
				var drafts = frontendSourceDrafts(request);
				var basePath = String((sourceRoot || file.getParentFile()).getCanonicalPath());
				var draftParts = [];
				Object.keys(drafts).sort().forEach(function (key) {
					try {
						var draftFile = new File(String(key)).getCanonicalFile();
						var draftPath = String(draftFile.getCanonicalPath());
						if (draftPath === basePath || draftPath.indexOf(basePath + File.separator) === 0) {
							draftParts.push(draftPath + ":" + sha256Hex(String(drafts[key])));
						}
					} catch (e1) {
					}
				});
				return [
					entry.name,
					canonicalPath(file),
					draft !== null ? "draft:" + sha256Hex(draft) : file.isFile() ? fileFingerprint(file) : "missing",
					sourceRoot && sourceRoot.isDirectory() ? directoryFingerprint(sourceRoot) : "",
					componentDir.isDirectory() ? directoryFingerprint(componentDir) : "",
					draftParts.join("|"),
					sources.fingerprint()
				].join(":");
			}).join("\n");
		} catch (e) {
			return "";
		}
	}

	// (one without a comment: kept in an entry, it would comment what follows)
	function flowScriptComments(text) {
		return text.split("\n").some(function (line) { return stripFlowScriptComment(line) !== line; });
	}

	// The object of a step holds its expressions entry by entry, as its source does; the one of a page is one expression.
	function stepObject(definition) {
		return definition.catalogProperty !== true && /^(object|fields)$/.test(definition.kind || definition.type);
	}

	// An object or a list typed as in the code, { id: local.row.key }, is the value the code gives; undefined for a text
	// the code does not read as one, as { ...input.row }. Only an expression, a template or a value holds expressions.
	function writtenValue(text, definition) {
		text = String(text || "").trim();
		var computed = /^(expression|template|value)$/.test(definition.kind) || stepObject(definition);
		if (!(computed ? /^(object|array|unknown|any)?$/ : /^(object|array)$/).test(computed ? definition.type || "" : definition.kind || definition.type || "") ||
				!isFlowScriptObjectLiteral(text) && !isFlowScriptArrayLiteral(text) || flowScriptComments(text)) return undefined;
		try { JSON.parse(text); return undefined; } catch (error) {}
		function read(value) {
			if (typeof value === "string") return computed || value.indexOf("${") < 0;
			return !value || typeof value !== "object" || Object.keys(value).every(function (key) {
				return (Array.isArray(value) || /^[A-Za-z_$][\w$]*$/.test(key) || text.indexOf("\"" + key + "\"") >= 0 || text.indexOf("'" + key + "'") >= 0) && read(value[key]);
			});
		}
		try {
			var value = normalizeTree(flowScriptValueFromToken(text, {}, 1));
			return read(value) && (definition.type !== "array" || Array.isArray(value)) && (definition.type !== "object" || !Array.isArray(value)) ? value : undefined;
		} catch (error) { return undefined; }
	}

	// An object of a component: literal values, or an object that reads sources of the page ({ item: route.params.id }),
	// which the page keeps as an expression. Anything else is refused, rather than kept as a text.
	function componentObject(value, definition) {
		if (value && typeof value === "object" && !Array.isArray(value)) return value;
		var text = String(value === undefined || value === null || typeof value === "object" ? "[]" : value).trim();
		if (text === "") return {};
		if (!stepObject(definition) && isFlowScriptObjectLiteral(text) && !flowScriptComments(text)) {
			try {
				new Function("return (" + text + "\n);"); // (compiled only)
				return { mode: "expression", expression: text };
			} catch (_notAnObject) { /* refused below */ }
		}
		throw new Error("Enter an object, such as { status: \"OPEN\" }.");
	}

	function flowTreeServiceEnv() {
		return {
			sourceForFlowDescription: sourceForFlowDescription,
			validateBlockDependencies: validateBlockDependencies,
			unknownBlockDiagnostic: function (name) {
				return flowScriptValidationService().unknownBlockDiagnostic(name);
			},
			unassignedLocalDiagnostics: function (analysis) {
				return flowScriptValidationService().unassignedLocalDiagnostics(analysis, "");
			},
			undeclaredInputDiagnostics: function (analysis, definition) {
				return flowScriptValidationService().undeclaredInputDiagnostics(analysis, definition);
			},
			listPageDiagnostics: function (definition, blocks) {
				return flowScriptValidationService().listPageDiagnostics(definition, blocks, listPageEnv());
			},
			// null for a value whose text would be read as another one: a text that holds ${ itself, or a comment
			flowScriptValueText: function (value, step) {
				if ((step ? /\\\$\{/ : /\$\{|\{\{/).test(JSON.stringify(value))) return null;
				// (laid out for a narrow field: a line holds 60 characters)
				var renderer = flowScriptRendererService();
				var text = step ? renderer.renderFlowScriptTemplateValue(value, {}, flowScriptRendererEnv(), "", 60)
					: renderer.flowScriptCompound(value, "", renderer.sourceLiteral, false, 60);
				return flowScriptComments(text) ? null : text;
			},
			debugSourceInfo: debugSourceInfo,
			debugSourceTarget: function(info,path,node){return loadEngineModule("debug-source-identities.js").target(info.uri,info.revision,path,node,info.lines);},
			yamlSourceEdit: function () { return loadEngineModule("yaml-source-edit.js"); },
			entityFieldUsages: function () { return loadEngineModule("entity-field-usages.js"); },
			entityFieldPlaces: function () { return loadEngineModule("entity-field-places.js"); },
			entityFieldAdditions: function () { return loadEngineModule("entity-field-additions.js"); },
			entityFieldPageAdditions: function () { return loadEngineModule("entity-field-page-additions.js"); },
			flowLibrary: loadFlowLibrary,
			sharedLock: sharedLock,
			nativeFlowMetadata: nativeFlowMetadata,
			// The inputs of a Flow edited from its tree: the types its header accepts, the conversion of a default value,
			// and the header entry written alone in the FlowScript.
			flowInputTypes: function () { return nativePropertyContract().inputTypes.slice(); },
			inputConversion: function () { return loadEngineModule("type-conversion.js"); },
			isFlowScriptSource: isFlowScriptSource,
			rewriteExpressionReferences: flowScriptParserService().rewriteExpressionReferences,
			flowScriptHeader: function (code) { return parseFlowScriptTopLevelObjectFromCode(code, "flow"); },
			flowScriptHeaderEntry: function (code, key, value) {
				return flowScriptRendererService().flowScriptHeaderEntry(code, key, normalizeTree(value),
					nativePropertyContract().locations(code, flowScriptParserService().sourceEnd));
			},
			flowScriptLocalEdit: flowScriptLocalEdit,
			flowScriptPlaces: flowScriptPlaces,
			sources: sourceView(currentActiveRequest()),
			sourceView: sourceView,
			sourcePaths: sourcePaths(),
			detachVirtualDefinitions: detachVirtualDefinitions,
			resolveVirtualDefinitions: resolveVirtualDefinitions,
			resultItemFields: resultItemFields,
			bindingItemContext: bindingItemContext,
			fullSyncDatabases: fullSyncDatabases,
			configNames: configNames,
			configEntry: configEntry,
			nodeEngineProperties: nodeEngineProperties,
			nodeOutputPath: nodeOutputPath,
			sourceAttributeNameCodec: sourceAttributeNameCodec,
			File: File,
			FileUtils: FileUtils,
			Arrays: Arrays,
			jsonMapper: jsonMapper,
			yamlMapper: yamlMapper,
			engineDir: engineDir,
			projectDir: projectDir,
			projectNameForRoot: projectNameForRoot,
			resourceRelativePath: resourceRelativePath,
			resolveBlockIcon: resolveBlockIcon,
			normalizeTree: normalizeTree,
			compact: compact,
			compactPlain: compactPlain,
			summaryText: summaryText,
			templateSyntax: templateSyntax(),
			blockCatalog: blockCatalog,
			blockDescriptor: blockDescriptor,
			filterVisibleDescriptors: catalogService().filterVisibleDescriptors,
			typeDescriptor: typeDescriptor,
			loadTypes: loadTypes,
			configurationDefinitions: configurationDefinitions,
			validateConfigurations: function (definition, request, namesBefore) {
				return projectConfigService().validateReferencedConfigurations(definition, request && request.tagContext, namesBefore);
			},
			effectiveConfigTrace: function (request, definition) {
				return projectConfigService().effectiveConfigTrace(request, definition, loadProjectEngineDefinition(), projectConfigEnv());
			},
			catalogDefinition: catalogDefinition,
			listFlowLibraries: listFlowLibraries,
			normalizeGraphBlockUses: normalizeGraphBlockUses,
			listProjectFragments: listProjectFragments,
			listProjectFlows: listProjectFlows,
			readFragment: readFragment,
			expandFragmentNodes: expandFragmentNodes,
			blockName: blockName,
			nodePath: nodePath,
			sourceFromDefinition: sourceFromDefinition,
			renderFlowScript: renderFlowScript,
			flowScriptSlotNames: flowScriptSlotNames,
			flowScriptArgKeys: flowScriptArgKeys,
			flowScriptPropKind: flowScriptPropKind,
			rememberImplicitNames: function(name,definition) { implicitNameState(name,definition,true,false); },
			parseYamlSource: parseYamlSource,
			canonicalFlowDefinition: canonicalFlowDefinition,
			parseSource: parseSource,
			sourceForFlowRequest: sourceForFlowRequest,
			expandFlowDefinition: expandFlowDefinition,
			blocksWithFlowHelpers: blocksWithFlowHelpers,
			analyzeFlowSource: analyzeFlowSource,
			analyzeFlowDefinition: analyzeFlowDefinition,
			analysisByNodeId: analysisByNodeId,
			currentProjectName: currentProjectName,
				visibleSearchFlows: visibleSearchFlows,
				projectEngineDefinitionForRequest: projectEngineDefinitionForRequest,
				projectSchemasDir: projectSchemasDir,
				readResultSchema: readResultSchema,
				readOutputSchema: readOutputSchema,
				writeOutputSchema: writeOutputSchema,
				deleteOutputSchema: deleteOutputSchema,
				declaredOutputSchema: declaredOutputSchema,
			declaredPropertyOutputSchema: declaredPropertyOutputSchema,
			resultSchemaFromAnalysis: resultSchemaFromAnalysis,
			schemaScore: schemaScore,
			schemaPaths: schemaPaths,
			schemaAtPath: schemaAtPath,
			schemaSimpleType: schemaSimpleType,
			schemaSummary: schemaSummary,
				objectSchema: objectSchema,
				requestableInputContract: requestableInputContract,
				requestableTargetUnknown: requestableTargetUnknown,
				requestableResultSchema: requestableResultSchema,
				requestableFlowDiagnostics: requestableFlowDiagnostics,
				frontendBlocksForSettings: frontendBlocksForSettings,
				frontendCreateDescriptorsForSettings: frontendCreateDescriptorsForSettings,
				frontendCreateDescriptorsForConfig: frontendCreateDescriptorsForConfig,
				planSourceCreation: function (recipe, context) {
					context.root = String(new File(projectDir(), sourcePaths().path("frontbuilder/" + context.builder)).getAbsolutePath());
					return loadEngineModule("source-creation-plan.js").plan(recipe, context, { File: File, raise: raise,
						sources: sourceView(context) });
				},
				sha256Hex: sha256Hex,
				responseBudget: responseBudget,
				describeFrontendDocument: describeFrontendDocument,
				performanceMark: frontendPerformanceMark,
				performanceDuration: frontendPerformanceDuration,
				nanoTime: function () { return JavaSystem.nanoTime(); },
				raise: raise,
				intOption: intOption
		};
	}

	function activeSlots(node, catalog) {
		return flowTreeService().activeSlots(node, catalog);
	}

	function slotDefinitions(catalog) {
		return flowTreeService().slotDefinitions(catalog);
	}

	function toYamlSource(value) {
		return flowTreeService().toYamlSource(value, flowTreeServiceEnv());
	}

	function intOption(value, fallback, min, max) {
		var number = Number(value);
		if (isNaN(number)) {
			number = fallback;
		}
		number = Math.floor(number);
		if (min !== undefined && number < min) {
			number = min;
		}
		if (max !== undefined && number > max) {
			number = max;
		}
		return number;
	}

	// The response text of a described tree, kept with its snapshot. The Studio asks the whole tree again after each
	// change of a project, on its UI thread, and the tree of a large frontend is megabytes: copying and serializing it
	// costs more than describing it again from the caches. The text is the one response() would produce.
	function DescribedTreeText(text) {
		this.text = text;
	}

	function describedTreeText(tree) {
		var text = tree.__flowResponseJson;
		if (typeof text !== "string") {
			text = JSON.stringify(sanitizeRuntimeValue(normalizeTree(tree)));
			try {
				// not enumerable: never part of a copy of the tree, gone with its snapshot
				Object.defineProperty(tree, "__flowResponseJson", { value: text, enumerable: false, configurable: true });
			} catch (ignored) {
			}
		}
		return text;
	}

	// serialized: answer a DescribedTreeText, which response() sends as is (the describeTree method)
	function describeTreeRequest(request, blocks, serialized) {
		request = request || {};
		if (String(request.target || "flow") === "engine" && String(request.projectDir || "")) {
			request = Object.assign({}, request);
			if (request.includeFrontendCatalog === undefined || request.includeFrontendCatalog === null) {
				request.includeFrontendCatalog = false;
			}
			if (request.includeFlowCatalog === undefined || request.includeFlowCatalog === null) {
				request.includeFlowCatalog = false;
			}
		}
		var cache = runtimeState.caches.treeSnapshots;
		var key = describeTreeCacheKey(request);
		var fingerprint = describeTreeFingerprint(request);
		var cached = readRuntimeMapCache(cache, key, fingerprint);
		if (cached) {
			return serialized ? new DescribedTreeText(describedTreeText(cached)) : normalizeTree(cached);
		}
		pruneDescribeTreeCacheFamily(cache, request);
		var shareable = String(request.target || "") === "engine";
		var tree = shareable ? readSharedEngineTree(key, fingerprint) : null;
		// the same engine tree asked meanwhile by another scope (the Studio and a warm-up) is described once
		var flight = !tree && shareable ? acquireSharedEngineTreeFlight(key, fingerprint) : null;
		var described = false;
		try {
			if (!tree && flight && flight.waited) {
				tree = readSharedEngineTree(key, fingerprint);
			}
			if (!tree) {
				tree = flowTreeService().describeTreeRequest(request, blocks, flowTreeServiceEnv());
				if (treeHasTransientError(tree)) {
					// described again next time: the failure may come from the toolchain (packages being installed after a
					// restart), which the fingerprint of the sources does not see
					seedAuthoringTreeCandidate(request, tree);
					var uncached = normalizeTree(tree);
					// nor by the Convertigo bridge, which keeps the responses of describeTree (engine 8.5 and later)
					uncached.cacheable = false;
					return uncached;
				}
				described = true;
			}
			// seeded first: the text shared with the other scopes is then the response, serialized once
			seedAuthoringTreeCandidate(request, tree);
			if (described && shareable) {
				writeSharedEngineTree(key, fingerprint, tree, function () { return describedTreeText(tree); });
			}
		} finally {
			releaseSharedEngineTreeFlight(flight);
		}
		var stored = writeRuntimeMapCache(cache, key, fingerprint, tree, "Flow virtual tree snapshots");
		return serialized ? new DescribedTreeText(describedTreeText(stored)) : normalizeTree(stored);
	}

	// Whether a tree shows a frontend model that could not be described ("Invalid model")
	function treeHasTransientError(tree) {
		var pending = tree ? [tree] : [];
		while (pending.length) {
			var node = pending.pop();
			if (!node) {
				continue;
			}
			if (node.kind === "error" && node.type === "frontendModel" && node.name === "modelError") {
				return true;
			}
			var children = node.children || [];
			for (var i = 0; i < children.length; i++) {
				pending.push(children[i]);
			}
		}
		return false;
	}

	// Engine trees are shared by every scope of the pool through the Convertigo shared
	// server map, as JSON strings: the tree a Studio refresh described in one scope serves
	// the palette running in another. Entries are keyed by the engine code version too,
	// since a shared entry outlives the scope that wrote it. Few large entries: LRU bound.
	var SHARED_ENGINE_TREES_KEY = "flow.engine.treeSnapshots";
	var SHARED_ENGINE_TREES_LIMIT = 4;
	var engineCodeFingerprintValue = "";
	var engineCodeFingerprintAt = 0;

	function engineCodeFingerprint() {
		var now = JavaSystem.currentTimeMillis();
		if (!engineCodeFingerprintValue || now - engineCodeFingerprintAt > 1000) {
			var parts = [];
			var engineFile = new File(engineDir(), "Engine.js");
			parts.push(engineFile.lastModified() + ":" + engineFile.length());
			var modules = new File(engineDir(), "modules").listFiles();
			for (var i = 0; modules && i < modules.length; i++) {
				parts.push(String(modules[i].getName()) + ":" + modules[i].lastModified() + ":" + modules[i].length());
			}
			parts.sort();
			engineCodeFingerprintValue = sha256Hex(parts.join("|"));
			engineCodeFingerprintAt = now;
		}
		return engineCodeFingerprintValue;
	}

	function sharedEngineTreeKey(key, fingerprint) {
		return sha256Hex(engineCodeFingerprint() + "\n" + key + "\n" + fingerprint);
	}

	function readSharedEngineTree(key, fingerprint) {
		try {
			var trees = sharedServerJavaMap(SHARED_ENGINE_TREES_KEY, null);
			var entry = trees ? trees.get(sharedEngineTreeKey(key, fingerprint)) : null;
			if (entry == null) {
				return null;
			}
			entry.put("usedAt", JavaSystem.nanoTime());
			var startedAt = JavaSystem.nanoTime();
			var tree = JSON.parse(String(entry.get("json")));
			frontendPerformanceDuration("cache.sharedEngineTree.parse", JavaSystem.nanoTime() - startedAt);
			return tree;
		} catch (e) {
			return null;
		}
	}

	// One description of an engine tree at a time per key in the server: the scopes asking it meanwhile wait for it, then
	// read it shared, instead of describing every document of its frontends again. Bounded wait: past it, or for a tree
	// that is not shared (a transient error), the waiter describes it itself.
	var SHARED_ENGINE_TREE_FLIGHTS_KEY = "flow.engine.treeFlights";
	var SHARED_ENGINE_TREE_FLIGHT_WAIT_SECONDS = 120;
	var TimeUnitMilliseconds = engineClass("java.util.concurrent.TimeUnit").MILLISECONDS;
	var JavaInterruptedException = engineClass("java.lang.InterruptedException");
	var JavaThread = engineClass("java.lang.Thread");

	function acquireSharedEngineTreeFlight(key, fingerprint) {
		try {
			var flights = sharedServerJavaMap(SHARED_ENGINE_TREE_FLIGHTS_KEY, null);
			if (!flights) {
				return null;
			}
			var flightKey = sharedEngineTreeKey(key, fingerprint);
			var lock = flights.get(flightKey);
			if (lock == null) {
				var created = new ReentrantLock();
				lock = flights.putIfAbsent(flightKey, created);
				if (lock == null) {
					lock = created;
				}
			}
			if (lock.tryLock()) {
				return { flights: flights, key: flightKey, lock: lock, waited: false };
			}
			var startedAt = JavaSystem.nanoTime();
			var acquired = lock.tryLock(SHARED_ENGINE_TREE_FLIGHT_WAIT_SECONDS * 1000, TimeUnitMilliseconds);
			frontendPerformanceDuration("cache.sharedEngineTree.flightWait", JavaSystem.nanoTime() - startedAt);
			return acquired ? { flights: flights, key: flightKey, lock: lock, waited: true } : null;
		} catch (e) {
			if (e && e.javaException instanceof JavaInterruptedException) {
				JavaThread.currentThread().interrupt();
			}
			return null;
		}
	}

	function releaseSharedEngineTreeFlight(flight) {
		if (!flight) {
			return;
		}
		try {
			if (flight.lock.getHoldCount() === 1 && !flight.lock.hasQueuedThreads()) {
				flight.flights.remove(flight.key, flight.lock);
			}
		} finally {
			flight.lock.unlock();
		}
	}

	// text: a function answering the serialized tree, called only when a shared map keeps it
	function writeSharedEngineTree(key, fingerprint, tree, text) {
		try {
			var trees = sharedServerJavaMap(SHARED_ENGINE_TREES_KEY, null);
			if (!trees || !tree || tree.ok === false) {
				return;
			}
			var startedAt = JavaSystem.nanoTime();
			var entry = new Packages.java.util.concurrent.ConcurrentHashMap();
			entry.put("json", typeof text === "function" ? text() : JSON.stringify(tree));
			entry.put("usedAt", JavaSystem.nanoTime());
			frontendPerformanceDuration("cache.sharedEngineTree.stringify", JavaSystem.nanoTime() - startedAt);
			trees.put(sharedEngineTreeKey(key, fingerprint), entry);
			while (trees.size() > SHARED_ENGINE_TREES_LIMIT) {
				var oldestKey = null;
				var oldestUsedAt = 0;
				var entries = trees.entrySet().iterator();
				while (entries.hasNext()) {
					var item = entries.next();
					var usedAt = Number(item.getValue().get("usedAt"));
					if (oldestKey === null || usedAt < oldestUsedAt) {
						oldestKey = item.getKey();
						oldestUsedAt = usedAt;
					}
				}
				trees.remove(oldestKey);
			}
		} catch (e) {
			// Sharing is an optimization: the scope keeps its own snapshot.
		}
	}

	function authoringTreeBaseRequest(request) {
		request = request || {};
		var includeBindings = request.includeBindings === true
			|| (request.includeBindings === undefined && !!request.property
				&& !!(request.focusPath || request.rootPath || request.path));
		var baseRequest = Object.assign({}, request, {
			focusPath: "",
			rootPath: "",
			path: "",
			detail: "full",
			includeChildren: true,
			includeBindings: includeBindings
		});
		delete baseRequest.mode;
		delete baseRequest.maxDepth;
		return baseRequest;
	}

	function authoringTreeBaseCacheKey(request) {
		return "authoring-base\n" + JSON.stringify({
			project: projectDir() ? canonicalPath(projectDir()) : "",
			surface: String(request.surface || "frontend"),
			builder: String(request.builder || ""),
			property: String(request.property || ""),
			sourceId: String(request.sourceId || ""),
			bindingTargetPath: String(request.bindingTargetPath || ""),
			bindingTargetSource: String(request.bindingTargetSource || ""),
			internalDeep: request.internalDeep === true,
			includeDefinition: request.includeDefinition === true,
			includeProperties: request.includeProperties === true,
			includeBindings: request.includeBindings === true,
			includeSource: request.includeSource === true,
			includeAnalysis: request.includeAnalysis === true,
			includeSchema: request.includeSchema === true || request.schema === true,
			includePrivate: request.includePrivate !== false,
			includeFrontendCatalog: request.includeFrontendCatalog !== false,
			includeFlowCatalog: request.includeFlowCatalog !== false
		});
	}

	function authoringTreeCandidateCacheKey(request) {
		return "authoring-candidate\n" + authoringTreeBaseCacheKey(request);
	}

	function seedAuthoringTreeCandidate(request, tree) {
		if (String(request && request.target || "") !== "engine"
				|| request.includeBindings !== false
				|| request.includeFrontendCatalog !== false) {
			return;
		}
		var frontends = frontendBindingTreeNode(tree, function (node) {
			return String(node && node.path || "") === "frontends";
		});
		var fingerprints = {};
		(frontends && frontends.children || []).forEach(function (builderNode) {
			if (!builderNode || String(builderNode.kind || "") !== "frontendBuilder") {
				return;
			}
			var candidateRequest = authoringTreeBaseRequest(Object.assign({}, request, {
				surface: "frontend",
				builder: String(builderNode.type || ""),
				property: "",
				sourceId: "",
				bindingTargetPath: "",
				bindingTargetSource: "",
				includeBindings: false,
				includeFrontendCatalog: false,
				includeFlowCatalog: false
			}));
			var fingerprintRequest = Object.assign({}, candidateRequest, { target: "engine" });
			var candidate = flowTreeService().authoringTreeBaseFromEngineTree(
				candidateRequest, tree, flowTreeServiceEnv());
			var fingerprint = describeTreeFingerprint(fingerprintRequest);
			fingerprints[String(builderNode.type || "")] = fingerprint;
			writeRuntimeMapCache(runtimeState.caches.treeSnapshots,
				authoringTreeCandidateCacheKey(candidateRequest),
				fingerprint, candidate,
				"Flow authoring tree snapshot candidates");
		});
		if (Object.keys(fingerprints).length) {
			tree.__flowAuthoringSnapshotFingerprints = fingerprints;
		}
	}

	function bridgeAuthoringTreeCandidate(request, fingerprint) {
		var snapshot = request && request.__flowBridgeDescribeTreeSnapshot;
		var fingerprints = snapshot && snapshot.__flowAuthoringSnapshotFingerprints;
		var builder = String(request && request.builder || "");
		if (!snapshot || !fingerprints || String(fingerprints[builder] || "") !== String(fingerprint || "")) {
			return null;
		}
		return flowTreeService().authoringTreeBaseFromEngineTree(
			request, snapshot, flowTreeServiceEnv());
	}

	function validAuthoringTreeCandidate(candidate, request) {
		if (!candidate || candidate.ok !== true || String(candidate.target || "") !== "authoring") {
			return false;
		}
		var builder = String(request && request.builder || "");
		if (String(candidate.surface || "") !== String(request && request.surface || "frontend")
				|| String(candidate.builder || "") !== builder) {
			return false;
		}
		var children = candidate.children || [];
		return children.length === 1
			&& String(children[0] && children[0].kind || "") === "frontendBuilder"
			&& String(children[0] && children[0].type || "") === builder;
	}

	function cachedAuthoringTreeBase(request, blocks) {
		return withReadOnlyMemo(function () {
			return computeCachedAuthoringTreeBase(request, blocks);
		});
	}

	function computeCachedAuthoringTreeBase(request, blocks) {
		frontendPerformanceMark("frontend.base.entry");
		var cache = runtimeState.caches.treeSnapshots;
		var baseRequest = authoringTreeBaseRequest(request);
		var fingerprintRequest = Object.assign({}, baseRequest, { target: "engine" });
		frontendPerformanceMark("frontend.base.beforeKey");
		var key = authoringTreeBaseCacheKey(baseRequest);
		frontendPerformanceMark("frontend.base.key");
		var fingerprint = describeTreeFingerprint(fingerprintRequest);
		frontendPerformanceMark("frontend.base.fingerprint");
		var cached = readRuntimeMapCache(cache, key, fingerprint);
		frontendPerformanceMark("frontend.base.cacheLookup");
		if (!cached) {
			var candidate = bridgeAuthoringTreeCandidate(baseRequest, fingerprint);
			var candidateOrigin = candidate ? "bridge" : "";
			if (!candidate) {
				candidate = readRuntimeMapCache(cache,
					authoringTreeCandidateCacheKey(baseRequest), fingerprint);
				candidateOrigin = candidate ? "runtime" : "";
			}
			if (!candidate) {
				candidate = sharedProjectionCandidate(baseRequest, fingerprint);
				candidateOrigin = candidate ? "projection" : "";
			}
			var validCandidate = validAuthoringTreeCandidate(candidate, baseRequest);
			frontendPerformanceMark(candidate
				? "frontend.base.sharedCandidateFound"
				: "frontend.base.sharedCandidateMissing");
			if (candidateOrigin) {
				frontendPerformanceMark("frontend.base.sharedCandidate." + candidateOrigin);
			}
			if (validCandidate) {
				cached = candidate;
				frontendPerformanceMark("frontend.base.sharedCandidateUsed");
			} else {
				if (candidate) {
					frontendPerformanceMark("frontend.base.sharedCandidateRejected");
				}
				cached = engineTreeAuthoringBase(baseRequest, blocks);
				if (cached) {
					frontendPerformanceMark("frontend.base.engineTreeSnapshot");
				} else {
					cached = flowTreeService().authoringTreeBaseRequest(baseRequest, blocks, flowTreeServiceEnv());
					frontendPerformanceMark("frontend.base.generate");
				}
			}
			cached = writeRuntimeMapCache(cache, key, fingerprint, cached, "Flow authoring tree snapshots");
			frontendPerformanceMark("frontend.base.cacheStore");
		}
		return cached;
	}

	// The frontend base of a builder from the engine projection another scope of the pool described (the Studio tree, the
	// engine palette of the same node, a warm-up plan), shared as JSON in the server map: the frontend palette of a page
	// runs in the authoring scope, the engine palette the Studio asks just before in another one, and both would describe
	// the documents of every source of the builder. The projection carries the builder subtree this scope would describe,
	// for the same sources (same fingerprint): its candidates are seeded here as a describe of this scope would.
	function sharedProjectionCandidate(baseRequest, fingerprint) {
		if (String(baseRequest.surface || "frontend") !== "frontend" || !String(baseRequest.builder || "")
				|| baseRequest.includeBindings !== false || baseRequest.includeFrontendCatalog !== false
				|| String(baseRequest.projectDir || "") === "") {
			return null;
		}
		try {
			var projectionRequest = Object.assign({}, baseRequest, {
				target: "engine",
				surface: "virtual",
				builder: "",
				detail: "full",
				includeFlowCatalog: true,
				flowCatalogOrigin: "project",
				includeCatalogLibraries: false
			});
			if (describeTreeFingerprint(projectionRequest) !== fingerprint) {
				return null;
			}
			var tree = readSharedEngineTree(describeTreeCacheKey(projectionRequest), fingerprint);
			if (!tree || tree.ok === false) {
				return null;
			}
			seedAuthoringTreeCandidate(projectionRequest, tree);
			return readRuntimeMapCache(runtimeState.caches.treeSnapshots,
				authoringTreeCandidateCacheKey(baseRequest), fingerprint);
		} catch (e) {
			return null;
		}
	}

	// Outside a frontend builder, the authoring base is the engine tree itself: derive
	// it from the cached engine snapshot the Studio projection already described.
	function engineTreeAuthoringBase(baseRequest, blocks) {
		if (String(baseRequest.surface || "frontend") === "frontend"
				|| String(baseRequest.target || "") !== "engine" || !String(baseRequest.engineSource || "")) {
			return null;
		}
		var engineTree = describeTreeRequest(Object.assign({}, baseRequest, {
			target: "engine",
			detail: "full"
		}), blocks);
		if (!engineTree || engineTree.ok === false) {
			return null;
		}
		return flowTreeService().authoringTreeBaseFromEngineTree(baseRequest, engineTree, flowTreeServiceEnv());
	}

	function authoringTreeRequest(request, blocks) {
		request = request || {};
		if (targetedFrontendBindingRequest(request)) {
			frontendPerformanceMark("frontend.targeted.beforeBase");
			var baseRequest = Object.assign({}, request, {
				property: "",
				sourceId: "",
				bindingTargetPath: "",
				bindingTargetSource: "",
				includeBindings: false
			});
			var targetedBase = cachedAuthoringTreeBase(baseRequest, blocks);
			frontendPerformanceMark("frontend.targeted.base");
			var targeted = flowTreeService().projectAuthoringTreeResponse(
				targetedBase, request, flowTreeServiceEnv());
			frontendPerformanceMark("frontend.targeted.project");
			return enrichTargetedFrontendBindingTree(targeted, request);
		}
		var cached = cachedAuthoringTreeBase(request, blocks);
		return normalizeTree(flowTreeService().projectAuthoringTreeResponse(cached, request, flowTreeServiceEnv()));
	}

	function targetedFrontendBindingRequest(request) {
		return String(request && request.surface || "frontend") === "frontend"
			&& request && request.includeBindings !== false
			&& !!String(request.property || "")
			&& !!String(request.focusPath || request.rootPath || request.path || "")
			&& String(request.detail || request.mode || "full") === "full";
	}

	function frontendBindingTreeNode(value, predicate) {
		if (!value || typeof value !== "object") {
			return null;
		}
		if (predicate(value)) {
			return value;
		}
		var children = value.children || [];
		for (var i = 0; i < children.length; i++) {
			var found = frontendBindingTreeNode(children[i], predicate);
			if (found) {
				return found;
			}
		}
		return null;
	}

	function frontendBindingNodeInfo(node) {
		var info = node && node.info;
		if (info && typeof info === "object") {
			return normalizeTree(info);
		}
		if (typeof info === "string" && info) {
			try {
				return JSON.parse(info);
			} catch (e) {
			}
		}
		return {};
	}

	function enrichTargetedFrontendBindingTree(tree, request) {
		frontendPerformanceMark("frontend.targeted.enrichEntry");
		tree = normalizeTree(tree || {});
		frontendPerformanceMark("frontend.targeted.normalize");
		var focusPath = String(request.focusPath || request.rootPath || request.path || "");
		var focused = frontendBindingTreeNode(tree, function (node) {
			return String(node.path || "") === focusPath;
		});
		frontendPerformanceMark("frontend.targeted.findFocus");
		var info = frontendBindingNodeInfo(focused);
		frontendPerformanceMark("frontend.targeted.nodeInfo");
		var sourcePath = String(info.sourcePath || info.sourceRelativePath || "");
		var mutationPath = String(info.sourceMutationPath || info.frontendModelPath || "");
		var property = String(request.property || "");
		if (!focused || !sourcePath || !mutationPath || !property) {
			return tree;
		}
		frontendPerformanceMark("frontend.targeted.beforeTrustedSource");
		var trustedSourceFile = frontendProjectedSourceFile(sourcePath);
		frontendPerformanceMark("frontend.targeted.trustedSource");
		var documentRequest = Object.assign({}, request, {
			sourceFile: sourcePath,
			sourcePath: sourcePath,
			__trustedSourceFile: trustedSourceFile,
			property: property,
			bindingTargetPath: mutationPath,
			bindingTargetSource: "",
			includeBindings: true
		});
		// Only the requested definition is enriched: the cached provider document is
		// read, never copied, and its other nodes are not walked.
		var entry = frontendDocumentEntry(documentRequest);
		var projected = frontendBindingTreeNode(entry.document && entry.document.tree || {}, function (node) {
			return String(node.sourceMutationPath || "") === mutationPath
				&& !!(node.propertyDefinitions && node.propertyDefinitions[property]);
		});
		var definition = projected && projected.propertyDefinitions
			&& projected.propertyDefinitions[property];
		if (!definition) {
			// An engine attribute ($$out) is no property of the provider: nothing to enrich. The focused node
			// still carries its own definitions, as an enriched one does: the picker reads them from this answer.
			info = resolveVirtualDefinitions(info);
			focused.info = typeof focused.info === "string" ? JSON.stringify(info) : info;
			return tree;
		}
		definition = enrichedFrontendBindingDefinition(entry, definition, documentRequest, projected.props);
		frontendPerformanceMark("frontend.document.enrich");
		// The focused node gets its own complete definitions: the shared entry plus
		// the context-specific binding sources of the requested property.
		info = resolveVirtualDefinitions(info);
		info.propertyDefinitions = info.propertyDefinitions || {};
		info.propertyDefinitions[property] = normalizeTree(definition);
		focused.info = typeof focused.info === "string" ? JSON.stringify(info) : info;
		return tree;
	}

	function authoringContractRequest(request, blocks) {
		return flowTreeService().authoringContractRequest(request || {}, blocks, flowTreeServiceEnv());
	}

	function authoringPaletteRequest(request, blocks) {
		return withReadOnlyMemo(function () {
			return computeAuthoringPaletteRequest(request, blocks);
		});
	}

	function computeAuthoringPaletteRequest(request, blocks) {
		request = request || {};
		if (request.target === "flow") {
			return flowTreeService().authoringPaletteRequest(request, blocks, flowTreeServiceEnv());
		}
		var treeRequest = flowTreeService().authoringPaletteTreeRequest(request, flowTreeServiceEnv());
		return flowTreeService().authoringPaletteFromTreeRequest(request, blocks,
			cachedAuthoringTreeBase(treeRequest, blocks), flowTreeServiceEnv());
	}

	// The warm-up plan of a project (Convertigo 8.5, FlowAuthoringWarmup): the requests the Studio sends first, which the
	// engine prepares in the background once the Studio is quiet, the higher priority first (whatever their project),
	// each only when its response is not on disk already. An item names its method, its options over the request the
	// Studio sends for that method (of the project, or of the Flow it names) and may run after other items of the plan
	// (after: their ids, skipped when one of them failed). The options are those the Studio sends (FlowVirtualProjector,
	// FlowStudioSupport): other options would prepare a response the Studio never asks.
	// stage "studio" (the Studio lists the projects): the tree of the project, its first expansion; for a project with a
	// frontend builder, after the trees of every project, its plan of the stage "project", whose computation prepares the
	// engine projection of its frontends (the frontbuilder companion started, the documents of its sources described),
	// which the first palette of one of its nodes needs.
	// stage "project" (the project is opened in the Studio): the palettes of its Flows, then of the layouts and pages of
	// its frontends, the two requests the Studio sends for such a node (its engine projection, then its frontend palette).
	// The plans are not kept on disk: computing the one of a project with frontends prepares its frontend runtime.
	var AUTHORING_WARMUP_FORMAT = "flow.authoring.warmup.v1";
	// the layouts and pages prepared at most, in the order of the tree: each palette is kept in memory and on disk
	var AUTHORING_WARMUP_FRONTEND_TARGETS = 24;

	function authoringWarmupPlanRequest(request) {
		request = request || {};
		var stage = String(request.stage || "studio");
		var items = [];
		var frontends = authoringWarmupHasFrontends(request);
		if (stage === "studio") {
			items.push({
				id: "tree",
				method: "describeTree",
				priority: 100,
				request: {
					includeFlowCatalog: true,
					flowCatalogOrigin: "project",
					includeCatalogLibraries: false,
					includeBindings: false,
					prewarmFrontendDocumentServer: request.studioMode === true
				}
			});
			if (frontends) {
				items.push({
					id: "frontend.runtime",
					method: "authoringWarmupPlan",
					priority: 10,
					after: ["tree"],
					// the request the engine sends at the opening of the project: the plan computed here serves it
					request: { stage: "project", studioMode: request.studioMode === true }
				});
			}
			return { ok: true, format: AUTHORING_WARMUP_FORMAT, stage: stage, items: items, cacheable: false };
		}
		if (stage !== "project") {
			return { ok: true, format: AUTHORING_WARMUP_FORMAT, stage: stage, items: items, cacheable: false };
		}
		(listProjectFlows().flows || []).forEach(function (flow) {
			items.push({
				id: "palette:flow:" + flow.name,
				method: "authoringPalette",
				flow: String(flow.name),
				priority: 80,
				request: authoringWarmupPaletteOptions("virtual", "")
			});
		});
		(frontends ? authoringWarmupFrontendTargets(request) : []).forEach(function (path) {
			items.push({
				id: "palette:engine:" + path,
				method: "authoringPalette",
				priority: 60,
				request: authoringWarmupPaletteOptions("virtual", path)
			});
			items.push({
				id: "palette:frontend:" + path,
				method: "authoringPalette",
				priority: 60,
				request: authoringWarmupPaletteOptions("frontend", path)
			});
		});
		return { ok: true, format: AUTHORING_WARMUP_FORMAT, stage: stage, items: items };
	}

	function authoringWarmupHasFrontends(request) {
		var engine = projectEngineDefinitionForRequest(request);
		return frontendCatalogService().frontbuilderSettings(engine.config || {}).length > 0;
	}

	// The options of the palette of a node as the Studio asks it (FlowStudioSupport.virtualAuthoringPaletteCategories,
	// then frontendBlockCategories for a node of a frontend).
	function authoringWarmupPaletteOptions(surface, focusPath) {
		return {
			surface: surface,
			focusPath: focusPath,
			position: "inside",
			detail: "compact",
			applyFallback: surface === "frontend"
		};
	}

	// The paths of the layouts and pages of the frontends of the project in its engine projection, in its order. The
	// projection is computed as the engine palette of one of them computes it, and kept for them.
	function authoringWarmupFrontendTargets(request) {
		var paletteRequest = Object.assign({}, request, authoringWarmupPaletteOptions("virtual", ""), { target: "engine" });
		delete paletteRequest.stage;
		delete paletteRequest.studioMode;
		var blocks = loadBlocks();
		var treeRequest = flowTreeService().authoringPaletteTreeRequest(paletteRequest, flowTreeServiceEnv());
		var base = cachedAuthoringTreeBase(treeRequest, blocks);
		var targets = [];
		function visit(node, depth) {
			if (!node || depth > 8 || targets.length >= AUTHORING_WARMUP_FRONTEND_TARGETS) {
				return;
			}
			var type = String(node.type || "");
			if (depth > 0 && (type === "page" || type === "layout") && String(node.path || "")) {
				targets.push(String(node.path));
			}
			(node.children || []).forEach(function (child) {
				visit(child, depth + 1);
			});
		}
		(base && base.children || []).forEach(function (node) {
			if (String(node && node.path || "") === "frontends") {
				visit(node, 0);
			}
		});
		return targets;
	}

	function authoringMutateRequest(request, blocks) {
		request = request || {};
		loadEngineModule("authoring-command-contract.js").validate(request, raise);
		if (request.mutation && request.mutation.target === "sources" && request.mutation.op === "renameResource") {
			if (request.sourceWritable === false || request.readOnly === true || request.readOnlyReference === true) {
				raise("READ_ONLY_SOURCE", "This source view does not allow resource mutations.");
			}
			return loadEngineModule("source-relocation-plan.js").plan(request.mutation, { root: String(projectDir()) }, {
				File: File, sources: sourceView(request), raise: raise,
				isSymbolicLink: function (file) { return java.nio.file.Files.isSymbolicLink(file.toPath()); },
				readText: function (file) {
					try {
						var bytes = FileUtils.readFileToByteArray(file);
						var text = String(java.nio.charset.StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(bytes)));
						if (text.indexOf("\u0000") >= 0) throw new Error("Binary source");
						return text;
					} catch (e) { raise("SOURCE_RELOCATION_NON_TEXT", "Relocation requires text sources; this source cannot be decoded without loss: " + file); }
				}
			});
		}
		// A clipboard transfer is an authoring command, not yet a source mutation.
		// Resolve its slot first even when the Flow request carries its source identity.
		if ((request.sourceFile || request.sourcePath) && !(request.target === "flow" && (request.transfer || request.action))) {
			return applySourceMutationRequest(request, blocks);
		}
		return flowTreeService().authoringMutateRequest(request, blocks, flowTreeServiceEnv());
	}

	function describeTreeCacheKey(request) {
		return describeTreeCacheFamilyKey(request) + "\n" + sha256Hex(describeTreeSourceFingerprintInput(request));
	}

	function describeTreeCacheFamilyKey(request) {
		var target = String(request.target || "flow");
		var project = projectDir() ? canonicalPath(projectDir()) : "";
		var sourceFile = String(request.sourceFile || request.sourcePath || "");
		var options = [
			String(request.sourceWritable !== false),
			String(request.readOnly === true),
			String(request.readOnlyReference === true),
			String(request.detail || request.mode || "full"),
			String(request.path || ""),
			JSON.stringify(Array.isArray(request.projectionPaths) ? request.projectionPaths : null),
			String(request.maxDepth || ""),
			String(request.includeChildren === false ? "no-children" : "children"),
			String(request.includeDefinition === true),
			String(request.includeProperties === true),
			String(request.includeBindings === false ? "no-bindings" : "bindings"),
			String(request.includeSource === true),
			String(request.includeAnalysis === true),
			String(request.includeSchema === true || request.schema === true),
			String(request.includePrivate === false ? "no-private" : "private"),
			String(request.includeFrontendCatalog === false ? "no-frontend-catalog" : "frontend-catalog"),
			String(request.includeFlowCatalog === false ? "no-flow-catalog" : "flow-catalog"),
			String(request.flowCatalogOrigin || ""),
			String(request.includeCatalogLibraries === false ? "no-catalog-libraries" : "catalog-libraries")
		].join("|");
		return [
			target,
			project,
			String(request.flowQName || ""),
			String(request.flowName || request.name || ""),
			sourceFile,
			options
		].join("\n");
	}

	function pruneDescribeTreeCacheFamily(cache, request) {
		if (!cache || !cacheUtils().clearMapWhere) {
			return 0;
		}
		var prefix = describeTreeCacheFamilyKey(request) + "\n";
		return cacheUtils().clearMapWhere(cache, function (key) {
			return String(key || "").indexOf(prefix) === 0;
		});
	}

	function describeTreeFingerprint(request) {
		var sourceFile = String(request.sourceFile || request.sourcePath || "");
		var sourceFileFingerprint = "";
		if (sourceFile) {
			try {
				sourceFileFingerprint = fileFingerprint(new File(sourceFile));
			} catch (e) {
				sourceFileFingerprint = "";
			}
		}
		// marked apart: the catalog fingerprint is measured from here, not since the call began
		var blocksKey = blocksCacheKey();
		frontendPerformanceMark("tree.fingerprint.blocks");
		var typesKey = typesCacheKey();
		frontendPerformanceMark("tree.fingerprint.types");
		return [
				blocksKey,
				typesKey,
				request.target === "engine" ? frontendCatalogFingerprintForRequest(request) : "",
				request.target === "engine" ? frontendModelFingerprintForRequest(request) : "",
				sourceFileFingerprint,
				sha256Hex(JSON.stringify(request.tagContext || {})),
				sha256Hex(JSON.stringify(request.config || {})),
				// Without its source, a Flow is read from its file: described again when the file changes.
				describeTreeChoicesStamp(request.target === "engine" || !request.flowSource),
				// A page shows the schema of the result of the Flows it calls: learned since, it is described again.
				request.target === "engine" ? String(generatedSchemaEpoch().get()) : "",
				String(request.privateCallsOnly === true),
				describeTreeSourceFingerprintInput(request)
			].join("\n");
	}

	// A property with choices lists objects of the project (flow.call: its Flows, fragment.use: its fragments, an entity
	// widget: the entities of model.yaml): a Flow created since is offered without a change of the source naming it
	// The lists proposed by the pickers come from the source view (drafts, removals, memory drafts): the stamp is
	// computed from the same view, so a tree kept in cache is described again when one of them changes.
	// A page also reads the header of the Flows it calls (the inputs a call proposes as parameters): with headers, the
	// stamp follows each save of a Flow, so that an input declared since is proposed without a change of the page.
	function describeTreeChoicesStamp(headers) {
		var root = projectDir();
		if (!root) return "";
		try {
			var flows = listProjectFlows();
			var flowNames = (flows.flows || []).map(function (flow) {
				return String(flow.name) + (headers === true ? ":" + String(flow.lastModified) + ":" + String(flow.size) : "");
			})
				.concat((flows.unsavedSources && flows.unsavedSources.items || []).map(function (item) { return String(item.qname); }));
			var fragmentNames = (listProjectFragments().fragments || []).map(function (fragment) { return String(fragment.name); });
			// a page proposes the FullSync databases of the project, which are none of its files
			return [flowNames.sort().join(","), fragmentNames.sort().join(","), headers === true ? (fullSyncDatabases() || []).sort().join(",") : "",
				String(new File(root, sourcePaths().path("data/model.yaml")).lastModified())].join("|");
		} catch (unreadable) {
			return "";
		}
	}

	function describeTreeSourceFingerprintInput(request) {
		if (request.target === "engine") {
			return String(request.engineSource || "");
		}
		if (request.definition !== undefined && request.definition !== null) {
			return JSON.stringify(normalizeTree(request.definition));
		}
		return String(request.flowSource || "");
	}

	function searchFlowRequest(request, blocks) {
		return flowTreeService().searchFlowRequest(request, blocks, flowTreeServiceEnv());
	}

	function applyMutationRequest(request, blocks) {
		var response = flowTreeService().applyMutationRequest(request, blocks, flowTreeServiceEnv());
		if (response && response.renamedNodes && String(request && request.target || "flow") === "flow") {
			moveRenamedNodeSchemas(request, response.renamedNodes);
		}
		return response;
	}

	// A learned output schema is stored under its node id: it follows a rename.
	function moveRenamedNodeSchemas(request, renamedNodes) {
		var dir = projectSchemasDir();
		var flowName = flowNameFor(request, {});
		if (!dir || !flowName) return;
		var flowDir = new File(dir, flowName);
		var files = flowDir.isDirectory() ? flowDir.listFiles() : null;
		if (!files) return;
		renamedNodes.forEach(function (rename) {
			var from = safeFilePart(rename.from) + ".";
			var to = safeFilePart(rename.to) + ".";
			for (var i = 0; i < files.length; i++) {
				var name = String(files[i].getName());
				if (name.indexOf(from) === 0 && /\.schema\.json$/.test(name)) {
					var target = new File(flowDir, to + name.substring(from.length));
					if (!target.exists()) files[i].renameTo(target);
				}
			}
		});
	}

	function blockCodeSourceMutationName(request, sourcePath, source) {
		var explicit = String(request.sourceBlockName || request.blockName || request.name || request.flowName || "").trim();
		if (explicit) {
			return explicit;
		}
		try {
			var meta = extractFlowScriptBlockMeta(source).meta || {};
			var metaName = String(meta.name || meta.blockId || meta.id || "").trim();
			if (metaName) {
				return metaName;
			}
		} catch (_ignoreMetaName) {
		}
		var sourceFile = new File(String(sourcePath || ""));
		var suffix = ".block.js";
		var fileName = String(sourceFile.getName());
		var fallback = fileName.endsWith(suffix) ? fileName.substring(0, fileName.length - suffix.length) : fileName;
		try {
			var projectRoot = request.projectDir ? new File(String(request.projectDir)) : projectDir();
			if (projectRoot) {
				var blocksDir = new File(projectRoot, sourcePaths().path("blocks"));
				var blocksPath = String(blocksDir.getCanonicalPath()) + String(File.separator);
				var filePath = String(sourceFile.getCanonicalPath());
				if (filePath.indexOf(blocksPath) === 0 && filePath.endsWith(suffix)) {
					return filePath.substring(blocksPath.length, filePath.length - suffix.length).replace(/[\\\/]+/g, ".");
				}
			}
		} catch (_ignorePathName) {
		}
		return fallback;
	}

	function applyBlockCodeSourceMutationRequest(request, blocks) {
		request = request || {};
		var sourcePath = String(request.sourceFile || request.sourcePath || "");
		var source = request.source !== undefined && request.source !== null
			? String(request.source)
			: request.flowSource !== undefined && request.flowSource !== null
				? String(request.flowSource)
				: String(FileUtils.readFileToString(new File(sourcePath), "UTF-8"));
		var extracted = extractFlowScriptBlockMeta(source);
		var meta = normalizeTree(extracted.meta || {});
		var runtime = String(blockCodeRuntimeFromMeta(meta) || "flow");
		if (runtime !== "flow") {
			raise("UNSUPPORTED_BLOCK_SOURCE_MUTATION", "Only FlowScript block implementations can be edited as Flow nodes: " + sourcePath);
		}
		var name = blockCodeSourceMutationName(request, sourcePath, source);
		var flowName = blockLocalName(name) || name || "Block";
		var response = applyMutationRequest(Object.assign({}, request, {
			target: "flow",
			name: flowName,
			flowName: flowName,
			flowSource: source,
			sourceFile: sourcePath,
			sourcePath: sourcePath
		}), blocks);
		if (response && response.ok && response.source !== undefined && response.source !== null) {
			var code = flowScriptBlockCodeSource(name, String(response.source), meta);
			response.source = code;
			response.code = code;
			response.name = name;
			response.format = "blockjs";
		}
		return response;
	}

	function applySourceMutationRequest(request, blocks) {
		request = request || {};
		var sourcePath = String(request.sourceFile || request.sourcePath || "");
		if (sourcePath.endsWith(".block.js")) {
			return applyBlockCodeSourceMutationRequest(request, blocks);
		}
		if (!sourcePath.endsWith(".flow.svelte") && !sourcePath.endsWith(".flow.css")) {
			return applyMutationRequest(request, blocks);
		}
		return applyFlowSvelteSourceMutationRequest(request);
	}

	function frontendRequestSourceFile(request, mustExist) {
		var trusted = request && request.__trustedSourceFile;
		if (trusted && typeof trusted.getAbsolutePath === "function") {
			return trusted;
		}
		var sourcePath = String(request && (request.sourceFile || request.sourcePath) || "");
		if (!sourcePath) {
			raise("MISSING_FRONTEND_SOURCE", "A Flow Svelte or Flow CSS source path is required.");
		}
		var sourceFile = new File(sourcePath);
		if (sourceFile.isAbsolute()) {
			// Absolute authoring paths are supplied by the resolved frontbuilder
			// settings or by a provider-produced tree. Canonicalization adds no access
			// boundary here and can stall for seconds on NFS; normalize lexically and
			// let the authoritative read report a missing file.
			return sourceFile.getAbsoluteFile().toPath().normalize().toFile();
		}
		return projectResourceFile(sourcePath, mustExist).file.getCanonicalFile();
	}

	function frontendProjectedSourceFile(sourcePath) {
		var base = projectDir();
		if (!base) {
			return frontendRequestSourceFile({ sourcePath: sourcePath }, true);
		}
		base = base.getAbsoluteFile();
		var projectPath = base.toPath().normalize();
		var sourceFile = new File(String(sourcePath || ""));
		var filePath = (sourceFile.isAbsolute() ? sourceFile.toPath() : projectPath.resolve(String(sourcePath || "")))
				.toAbsolutePath().normalize();
		if (!filePath.startsWith(projectPath)) {
			raise("RESOURCE_PATH_NOT_ALLOWED", "Flow frontend source path escapes the project: " + sourcePath);
		}
		var normalized = String(projectPath.relativize(filePath)).replace(/\\/g, "/");
		var allowed = normalized.indexOf(sourcePaths().path("frontbuilder") + "/") === 0
				&& (normalized.endsWith(".flow.svelte") || normalized.endsWith(".flow.css"));
		if (!allowed) {
			raise("RESOURCE_PATH_NOT_ALLOWED", "Flow frontend source path is not allowed: " + normalized);
		}
		// This path comes from the focused node in the provider-produced authoring
		// tree, not from the caller. It has already been constrained to the project
		// and to an allowed frontend resource. Avoid canonical/stat calls here: on
		// NFS they can block for seconds. The subsequent read remains authoritative
		// and fails if the projected source disappeared.
		return filePath.toFile();
	}

	function frontendBindingActionSchemas(document, request, projectRoot, known) {
		var model = document && document.model || {};
		var calls = {};
		(model.backendCalls || []).forEach(function (call) {
			if (call && call.id && call.requestable) {
				calls[String(call.id)] = call;
			}
		});
		var projectName = projectNameForRoot(projectRoot) || currentProjectName(request);
		var schemas = {};
		var notes = {};
		// The result of each requestable is read once: the calls of a page name the same few.
		var results = known || {};
		function resultOf(requestable) {
			var key = "=" + flowTreeService().callTargetKey(requestable, projectName);
			if (!Object.prototype.hasOwnProperty.call(results, key)) {
				results[key] = null;
				try {
					results[key] = frontendCallResult(requestable, projectName, projectRoot);
				} catch (_unavailableResult) {
				}
			}
			return results[key];
		}
		function setActionEntry(entries, action, value) {
			entries[String(action.id)] = value;
			if (action.target) {
				entries[String(action.target)] = value;
			}
			// Backend results are also read by sequence (".Seq" or ".Seq#marker").
			if (action.resultKey) {
				entries[String(action.resultKey)] = value;
			}
		}
		function setActionSchema(action, schema) {
			setActionEntry(schemas, action, normalizeTree(schema));
		}
		(model.clientActions || []).forEach(function (action) {
			var call = action && calls[String(action.backendCall || "")];
			if (!action || !action.id || !call) {
				return;
			}
			if (call.outputSchema && typeof call.outputSchema === "object") {
				setActionSchema(action, call.outputSchema);
				return;
			}
			var requestable = String(call.requestable || "");
			if (action.kind === "fullSync" || requestable.indexOf("fs://") === 0) {
				return;
			}
			var result = resultOf(requestable);
			if (result && result.schema) {
				setActionSchema(action, result.schema);
			}
			// The State the call writes to says where its paths come from and, while no run told them, what to do.
			if (result && result.flow) {
				setActionEntry(notes, action, frontendCallResultNote(result));
			}
		});
		if (Object.keys(notes).length) {
			// Read by the binding sources with the schemas (frontend-catalog-service.js); no action has this id.
			schemas["#resultNotes"] = notes;
		}
		return schemas;
	}

	function frontendBindingEnv() {
		return {
			performanceMark: frontendPerformanceMark,
			normalizeTree: normalizeTree,
			cloneTree: function (value) {
				return JSON.parse(JSON.stringify(value));
			},
			schemaPaths: schemaPaths,
			schemaArrayPaths: schemaArrayPaths,
			schemaLeafEntries: schemaLeafEntries,
			schemaSimpleType: schemaSimpleType,
			schemaAtPath: schemaAtPath,
			schemaIsLeaf: isLeafSchema,
			schemaIsMetaKey: isSchemaMetaKey
		};
	}

	// The binding detail a request asks for. "lazy" (a picker opening) enriches
	// with their paths only the sources that bindingValue reads and those that
	// bindingDetailSources lists; the others carry their root type and
	// pathsDeferred, to be asked again with bindingDetailSources.
	function frontendBindingDetailOptions(request) {
		var service = frontendCatalogService();
		if (String(request && request.bindingDetail || "") !== "lazy") {
			return { detail: "full", detailedKeys: {} };
		}
		var detailedKeys = service.bindingValueSourceKeys(request.bindingValue);
		var sources = request.bindingDetailSources;
		(Object.prototype.toString.call(sources) === "[object Array]" ? sources : []).forEach(function (source) {
			if (source && typeof source === "object") {
				detailedKeys[service.bindingSourceKey(source)] = true;
			}
		});
		return { detail: "lazy", detailedKeys: detailedKeys };
	}

	function enrichFrontendBindingSources(document, request, projectRoot) {
		if (request && request.includeBindings === false) {
			return document;
		}
		frontendPerformanceMark("frontend.enrich.beforeActionSchemas");
		var actionSchemas = frontendBindingActionSchemas(document, request, projectRoot);
		frontendPerformanceMark("frontend.enrich.actionSchemas");
		var detail = frontendBindingDetailOptions(request);
		var enriched = frontendCatalogService().enrichBindingSources(document,
			actionSchemas, frontendBindingEnv(), {
				property: request && request.property || "",
				sourceId: request && request.sourceId || "",
				bindingTargetPath: request && request.bindingTargetPath || "",
				bindingDetail: detail.detail,
				detailedKeys: detail.detailedKeys
			});
		frontendPerformanceMark("frontend.enrich.catalog");
		return enriched;
	}

	// One binding definition of a cached provider document, enriched. The schemas
	// its sources read are computed once per revision of the document (and of the
	// action schemas), and each source is enriched once per revision and detail.
	// props are the properties of its node: its described items read a sibling one.
	function enrichedFrontendBindingDefinition(entry, definition, request, props) {
		frontendPerformanceMark("frontend.enrich.beforeActionSchemas");
		var actionSchemas = frontendBindingActionSchemas(entry.document, request, entry.projectRoot);
		frontendPerformanceMark("frontend.enrich.actionSchemas");
		var service = frontendCatalogService();
		var revision = entry.fingerprint + "\n" + sha256Hex(JSON.stringify(actionSchemas));
		var contexts = runtimeState.caches.frontendBindingContexts;
		var context = readRuntimeMapCache(contexts, entry.revisionKey, revision);
		if (!context) {
			context = writeRuntimeMapCache(contexts, entry.revisionKey, revision,
				service.bindingSchemaContext(entry.document, actionSchemas, frontendPerformanceMark),
				"Svelte binding source schemas");
		}
		frontendPerformanceMark("frontend.enrich.context");
		var detail = frontendBindingDetailOptions(request);
		var candidates = runtimeState.caches.frontendBindingCandidates;
		var enriched = service.enrichBindingDefinition(definition, context, frontendBindingEnv(), {
			sourceId: request && request.sourceId || "",
			detail: detail.detail,
			detailedKeys: detail.detailedKeys,
			props: props,
			candidateCache: function (index, key, level, compute) {
				var cacheKey = entry.key + "\n" + index + "\n" + key + "\n" + level;
				var cached = readRuntimeMapCache(candidates, cacheKey, revision);
				if (!cached) {
					cached = writeRuntimeMapCache(candidates, cacheKey, revision, { fields: compute() },
						"Svelte binding sources");
				}
				return cached.fields;
			}
		});
		frontendPerformanceMark("frontend.enrich.candidates");
		return enriched;
	}

	function describeFrontendDocument(request) {
		request = request || {};
		var entry = frontendDocumentEntry(request);
		var enriched = enrichFrontendBindingSources(entry.document, request, entry.projectRoot);
		frontendPerformanceMark("frontend.document.enrich");
		return enriched;
	}

	// The provider document of a request as the caches hold it (never enriched,
	// to be read only), with its cache key, its revision and its project root.
	function frontendDocumentEntry(request) {
		request = request || {};
		frontendPerformanceMark("frontend.document.beforeSourceFile");
		var sourcePath = String(request.sourceFile || request.sourcePath || "");
		var sourceFile = frontendRequestSourceFile(request, request.source === undefined || request.source === null);
		frontendPerformanceMark("frontend.document.sourceFile");
		var source = request.source !== undefined && request.source !== null
			? String(request.source)
			: sourceView(request).read(sourceFile);
		frontendPerformanceMark("frontend.document.sourceRead");
		var resourceRoot = frontendSvelteResourceRoot(request);
		var projectRoot = fileForProjectPath(new File("."), request.projectDir || "") || projectDir() || new File(".");
		var projectName = projectNameForRoot(projectRoot) || currentProjectName(request);
		var drafts = frontendSourceDrafts(request);
		var cache = runtimeState.caches.frontendDocuments;
		var persistentCacheEligible = request.includeBindings === false;
		var key = [
			"provider-authoring-v2",
			String(sourceFile.getAbsolutePath()),
			String(resourceRoot.getAbsolutePath()),
			String(projectRoot.getAbsolutePath()),
			projectName,
			String(request.property || ""),
			String(request.sourceId || ""),
			String(request.bindingTargetPath || ""),
			String(request.bindingTargetSource || ""),
			String(request.includeBindings !== false),
			String(request.sourceTree === true)
		].join("\n");
		var fingerprint = frontendDocumentFingerprint(source, drafts, sourceFile, resourceRoot, projectRoot, request);
		frontendPerformanceMark("frontend.document.fingerprint");
		var revisionKey = [
			"provider-authoring-binding-schemas-v1",
			String(sourceFile.getAbsolutePath()),
			String(resourceRoot.getAbsolutePath()),
			String(projectRoot.getAbsolutePath()),
			projectName
		].join("\n");
		function documentEntry(document) {
			return {
				document: document,
				key: key,
				fingerprint: fingerprint,
				revisionKey: revisionKey,
				projectRoot: projectRoot
			};
		}
		var cached = readRuntimeMapCache(cache, key, fingerprint);
		frontendPerformanceMark("frontend.document.memoryCache");
		if (cached) {
			prewarmFrontendDocumentServer(request, resourceRoot, sourceFile);
			return documentEntry(cached);
		}
		var persistent = persistentCacheEligible ? readPersistentFrontendDocument(key, fingerprint) : null;
		frontendPerformanceMark("frontend.document.persistentCache");
		if (persistent) {
			prewarmFrontendDocumentServer(request, resourceRoot, sourceFile);
			return documentEntry(writeRuntimeMapCache(cache, key, fingerprint, persistent, "Svelte front documents"));
		}
		// Every source layout uses the provider's model and descriptor contract.
		// Speed comes from the document caches and persistent provider, not a second AST projection.
		var sourceTemp = File.createTempFile("c8o-front-document-source-", ".flow.svelte");
		var draftsTemp = File.createTempFile("c8o-front-document-drafts-", ".json");
		try {
			FileUtils.writeStringToFile(sourceTemp, source, "UTF-8");
			FileUtils.writeStringToFile(draftsTemp, JSON.stringify(drafts), "UTF-8");
			var cliArgs = [
				"--source-file", String(sourceFile.getAbsolutePath()),
				"--source-input", String(sourceTemp.getAbsolutePath()),
				"--drafts", String(draftsTemp.getAbsolutePath()),
				"--source-removals", JSON.stringify(request.sourceRemovals || []),
				"--cache-key", fingerprint,
				"--flow-source-root", sourcePaths().root,
				"--source-codec-file", String(engineModuleFile("source-attribute-name-codec.js").getAbsolutePath()),
				"--resource-root", String(resourceRoot.getAbsolutePath()),
				"--project-root", String(projectRoot.getAbsolutePath()),
				"--project-name", projectName,
				"--engine-model"
			];
			var catalogCacheKey = frontendCatalogCacheKey(request);
			if (catalogCacheKey) {
				cliArgs.push("--catalog-cache-key", catalogCacheKey);
			}
			frontendReferenceCliArgs(projectRoot, resourceRoot).forEach(function (arg) {
				cliArgs.push(arg);
			});
			if (request.property) {
				cliArgs.push("--property", String(request.property));
			}
			if (request.sourceId) {
				cliArgs.push("--source-id", String(request.sourceId));
			}
			if (request.bindingTargetPath) {
				cliArgs.push("--binding-target-path", String(request.bindingTargetPath));
			}
			if (request.bindingTargetSource) {
				cliArgs.push("--binding-target-source", String(request.bindingTargetSource));
			}
			if (request.includeBindings === false) {
				cliArgs.push("--without-bindings");
			}
			if (request.sourceTree === true) {
				cliArgs.push("--source-tree");
			}
			var reuseKey = "";
			try {
				reuseKey = frontendDocumentReuseKey(source, drafts, sourceFile, resourceRoot, projectRoot, request);
			} catch (reuseKeyError) {
				reuseKey = "";
			}
			frontendPerformanceMark("frontend.document.providerPrepare");
			var providerStartedAt = JavaSystem.nanoTime();
			var answered = {};
			// FRONTBUILDER_DOCUMENT_REUSE_KEY: an environment variable an older provider ignores
			var result = frontendDescribeDocument(resourceRoot, cliArgs,
				reuseKey ? { FRONTBUILDER_DOCUMENT_REUSE_KEY: reuseKey } : null, answered);
			var providerNanos = JavaSystem.nanoTime() - providerStartedAt;
			frontendPerformanceMark("frontend.document.provider");
			if (!result || !result.model) {
				var error = new Error("Svelte front document did not return a valid model.");
				error.code = "FRONTEND_DOCUMENT_INVALID_RESULT";
				error.hint = "Check src-builder/frontDocumentCli.ts output for " + sourcePath + ".";
				throw error;
			}
			if (persistentCacheEligible) {
				// The first provider request may install the frontbuilder and update package metadata.
				// Store the document under the post-install fingerprint so the next Engine runtime can reuse it.
				fingerprint = frontendDocumentFingerprint(source, drafts, sourceFile, resourceRoot, projectRoot, request);
				frontendPerformanceMark("frontend.document.postInstallFingerprint");
			}
			var cachedResult = writeRuntimeMapCache(cache, key, fingerprint, result, "Svelte front documents");
			if (persistentCacheEligible) {
				writePersistentFrontendDocument(key, fingerprint, cachedResult, answered.text, providerNanos);
			}
			frontendPerformanceMark("frontend.document.cacheStore");
			return documentEntry(cachedResult);
		} finally {
			try {
				sourceTemp["delete"]();
			} catch (e1) {
			}
			try {
				draftsTemp["delete"]();
			} catch (e2) {
			}
		}
	}

	function prewarmFrontendDocumentServer(request, resourceRoot, sourceFile) {
		if (!request || request.prewarmFrontendDocumentServer !== true || !sourceFile) {
			return;
		}
		try {
			startFrontendDocumentServer(resourceRoot);
		} catch (e) {
			runtimeState.frontendDocumentServerStats.errors++;
			frontendStudioLog("[Svelte front document server] Unable to prewarm: "
				+ String(e && e.message || e), true);
		}
	}

	function frontendDocumentCacheDir() {
		return new File(Packages.java.lang.System.getProperty("java.io.tmpdir"),
			"convertigo-flow-cache/frontend-documents-v1");
	}

	function secureFrontendDocumentCacheDir(directory) {
		if (!directory.isDirectory()) {
			directory.mkdirs();
		}
		try {
			directory.setReadable(false, false);
			directory.setWritable(false, false);
			directory.setExecutable(false, false);
			directory.setReadable(true, true);
			directory.setWritable(true, true);
			directory.setExecutable(true, true);
		} catch (e) {
		}
		return directory;
	}

	function persistentFrontendDocumentFile(key, fingerprint) {
		return new File(secureFrontendDocumentCacheDir(frontendDocumentCacheDir()),
			sha256Hex(String(key) + "\n" + String(fingerprint)) + ".json");
	}

	// The front documents are kept with the authoring responses, in the authoring cache of the engine (its local
	// working directory, else its workspace): one store on disk, cleared and bounded with them. An engine without it
	// keeps them in its temporary folder.
	function authoringDocumentStore() {
		try {
			var support = Packages.com.twinsoft.convertigo.engine.flow.FlowStudioSupport;
			return typeof support.keepAuthoringDocument === "function" ? support : null;
		} catch (e) {
			return null;
		}
	}

	function authoringDocumentKey(key, fingerprint) {
		return sha256Hex("frontend-document-v1\n" + String(key) + "\n" + String(fingerprint));
	}

	function readPersistentFrontendDocument(key, fingerprint) {
		var stats = runtimeState.persistentFrontendDocuments;
		var store = authoringDocumentStore();
		if (store) {
			var answer = null;
			try {
				var text = store.authoringDocument(authoringDocumentKey(key, fingerprint));
				answer = text === null || text === undefined ? null : JSON.parse(String(text));
			} catch (e) {
				stats.errors++;
			}
			if (answer && answer.result && answer.result.model) {
				stats.hits++;
				return answer.result;
			}
			stats.misses++;
			return null;
		}
		var file = persistentFrontendDocumentFile(key, fingerprint);
		if (!file.isFile()) {
			stats.misses++;
			return null;
		}
		try {
			var envelope = JSON.parse(String(FileUtils.readFileToString(file, "UTF-8")));
			if (!envelope || envelope.version !== 1 || envelope.fingerprint !== fingerprint || !envelope.result) {
				throw new Error("Invalid persistent frontend document cache entry.");
			}
			stats.hits++;
			file.setLastModified(new Date().getTime());
			return envelope.result;
		} catch (e) {
			stats.errors++;
			stats.misses++;
			try {
				file["delete"]();
			} catch (ignored) {
			}
			return null;
		}
	}

	function prunePersistentFrontendDocuments() {
		var stats = runtimeState.persistentFrontendDocuments;
		if (stats.pruned) {
			return;
		}
		stats.pruned = true;
		var directory = frontendDocumentCacheDir();
		var files = directory.isDirectory() ? directory.listFiles() : null;
		if (!files || files.length <= 256) {
			return;
		}
		var entries = Arrays.asList(files).toArray().filter(function (file) {
			return file.isFile() && String(file.getName()).endsWith(".json");
		}).sort(function (left, right) {
			return Number(left.lastModified()) - Number(right.lastModified());
		});
		for (var i = 0; i < entries.length - 256; i++) {
			try {
				entries[i]["delete"]();
			} catch (ignored) {
			}
		}
	}

	// text: the document as its provider answered it, kept without serializing it again
	function writePersistentFrontendDocument(key, fingerprint, result, text, computeNanos) {
		var stats = runtimeState.persistentFrontendDocuments;
		var store = authoringDocumentStore();
		if (store) {
			try {
				// the request does not wait: the writer of the authoring cache compresses and writes it
				if (store.keepAuthoringDocument(authoringDocumentKey(key, fingerprint),
						text ? String(text) : JSON.stringify({ result: result }), Math.round(Number(computeNanos) || 0))) {
					stats.writes++;
				}
			} catch (e) {
				stats.errors++;
			}
			return;
		}
		var file = persistentFrontendDocumentFile(key, fingerprint);
		var temporary = null;
		try {
			prunePersistentFrontendDocuments();
			temporary = File.createTempFile("frontend-document-", ".json", file.getParentFile());
			FileUtils.writeStringToFile(temporary, JSON.stringify({
				version: 1,
				fingerprint: fingerprint,
				result: result
			}), "UTF-8");
			temporary.setReadable(false, false);
			temporary.setWritable(false, false);
			temporary.setReadable(true, true);
			temporary.setWritable(true, true);
			replaceFile(temporary, file);
			file.setReadable(false, false);
			file.setWritable(false, false);
			file.setReadable(true, true);
			file.setWritable(true, true);
			stats.writes++;
		} catch (e) {
			stats.errors++;
			if (temporary) {
				try {
					temporary["delete"]();
				} catch (ignored) {
				}
			}
		}
	}

	function frontendFingerprintFiles(root, suffixes, entries, visited) {
		if (!root || !root.exists()) {
			return;
		}
		var canonical = canonicalPath(root);
		var visitKey = canonical + "|" + suffixes.join(",");
		if (visited[visitKey]) {
			return;
		}
		visited[visitKey] = true;
		if (root.isFile()) {
			var name = String(root.getName());
			if (suffixes.some(function (suffix) { return name.endsWith(suffix); })) {
				entries.push(canonical + "\n" + root.lastModified() + "\n" + root.length());
			}
			return;
		}
		var files = root.listFiles();
		if (!files) {
			return;
		}
		Arrays.asList(files).toArray().sort(function (left, right) {
			return String(left.getName()).localeCompare(String(right.getName()));
		}).forEach(function (file) {
			frontendFingerprintFiles(file, suffixes, entries, visited);
		});
	}

	function frontendResourceProjectRoot(resourceRoot) {
		if (!resourceRoot) {
			return null;
		}
		var root = resourceRoot;
		var suffix = "/" + sourcePaths().root;
		while (root && !String(root.getAbsolutePath()).replace(/\\/g, "/").endsWith(suffix)) {
			root = root.getParentFile();
		}
		return root && flowProjectRootFromFlowDir(root);
	}

	function frontendReferenceRoots(projectRoot, resourceRoot) {
		var resourceProjectRoot = frontendResourceProjectRoot(resourceRoot);
		var resourceProjectName = resourceProjectRoot
			? String(projectNameForRoot(resourceProjectRoot) || "")
			: "";
		// Supply all portable-block providers explicitly. Their locations need not
		// be adjacent to the frontend provider (Eclipse links and Git worktrees).
		var roots = [flowProjectRootFromFlowDir(engineDir())]
			.concat(referencedProjectRoots(sourcePaths().path("blocks"), projectRoot || projectDir()))
			.concat(referencedProjectRoots(sourcePaths().path("frontbuilder/svelte"), projectRoot || projectDir()));
		var seen = {};
		return roots.filter(function (root) {
			if (!root) return false;
			var key = canonicalPath(root);
			if (seen[key]) return false;
			seen[key] = true;
			return true;
		})
			.filter(function (root) {
				return !resourceProjectName || String(projectNameForRoot(root) || "") !== resourceProjectName;
			});
	}

	function frontendReferenceCliArgs(projectRoot, resourceRoot) {
		var args = [];
		frontendReferenceRoots(projectRoot, resourceRoot).forEach(function (root) {
			args.push("--reference-root", String(root.getAbsolutePath()));
			args.push("--reference-project", String(projectNameForRoot(root)) + "=" + String(root.getAbsolutePath()));
		});
		return args;
	}

	function frontendDocumentDependenciesFingerprint(sourceFile, resourceRoot, projectRoot) {
		var dependencies = frontendDocumentDependencies(sourceFile, resourceRoot, projectRoot);
		return sha256Hex(dependencies.stable + "\n" + dependencies.mutable.join("\n"));
	}

	// The key under which the companion keeps the document it described for the next mutation: what makes the document
	// (the page, the drafts of the other sources, the dependencies) without the date and the draft of the page itself,
	// which a save changes while the content stays the same.
	function frontendDocumentReuseKey(source, drafts, sourceFile, resourceRoot, projectRoot, request) {
		var self = canonicalPath(sourceFile);
		var others = {};
		Object.keys(drafts || {}).sort().forEach(function (path) {
			if (canonicalPath(new File(path)) !== self) {
				others[path] = drafts[path];
			}
		});
		var removals = (request && request.sourceRemovals || []).filter(function (path) {
			return canonicalPath(new File(String(path))) !== self;
		});
		var dependencies = frontendDocumentDependencies(sourceFile, resourceRoot, projectRoot);
		return sha256Hex([
			self,
			source,
			JSON.stringify(others),
			JSON.stringify(removals),
			fileFingerprint(engineModuleFile("source-attribute-name-codec.js")),
			dependencies.stable,
			dependencies.mutable.filter(function (entry) {
				return entry.split("\n")[0] !== self;
			}).join("\n")
		].join("\n"));
	}

	function frontendDocumentDependencies(sourceFile, resourceRoot, projectRoot) {
		var referenceRoots = frontendReferenceRoots(projectRoot, resourceRoot);
		var stableCacheKey = [
			canonicalPath(resourceRoot),
			canonicalPath(projectRoot),
			referenceRoots.map(canonicalPath).sort().join("\n")
		].join("\n");
		var stableFingerprint = runtimeState.frontendDependencyFingerprints[stableCacheKey];
		var toolRoot = frontendSvelteToolRoot(resourceRoot, "src-builder/frontDocumentCli.ts");
		var sourceRoot = sourceFile && sourceFile.getParentFile();
		while (sourceRoot && String(sourceRoot.getName()) !== "src") {
			sourceRoot = sourceRoot.getParentFile();
		}
		if (!stableFingerprint) {
			var stableEntries = [];
			var stableVisited = {};
			[
				{ root: new File(resourceRoot, "components"), suffixes: [".svelte"] },
				{ root: new File(resourceRoot, "ui"), suffixes: [".uiblock.json"] },
				{ root: new File(toolRoot, "components"), suffixes: [".svelte"] },
				{ root: new File(toolRoot, "ui"), suffixes: [".uiblock.json"] },
				{ root: new File(toolRoot, "src-builder"), suffixes: [".ts"] },
				{ root: new File(toolRoot, "package.json"), suffixes: ["package.json"] },
				{ root: new File(toolRoot, "package-lock.json"), suffixes: ["package-lock.json"] },
				{ root: new File(engineDir(), "blocks"), suffixes: [".block.js", ".browser.js"] }
			].forEach(function (target) {
				frontendFingerprintFiles(target.root, target.suffixes, stableEntries, stableVisited);
			});
			referenceRoots.forEach(function (root) {
				frontendFingerprintFiles(new File(root, sourcePaths().path("blocks")),
					[".block.js", ".browser.js"], stableEntries, stableVisited);
				frontendFingerprintFiles(new File(root, sourcePaths().path("frontbuilder/svelte/components")),
					[".flow.svelte", ".svelte"], stableEntries, stableVisited);
			});
			stableEntries.sort();
			stableFingerprint = sha256Hex(stableEntries.join("\n"));
			runtimeState.frontendDependencyFingerprints[stableCacheKey] = stableFingerprint;
		}
		// Project authoring sources may also be changed by Studio reloads or a
		// filesystem watcher. Keep this small part live so persistent cache keys
		// remain valid across Flow runtime generations.
		var mutableEntries = [];
		var mutableVisited = {};
		[
			{ root: sourceRoot, suffixes: [".flow.svelte", ".flow.css", ".flow-route.json"] },
			{ root: new File(projectRoot, sourcePaths().path("blocks")), suffixes: [".block.js", ".browser.js"] },
			{ root: new File(projectRoot, sourcePaths().path("frontbuilder/svelte/components")), suffixes: [".svelte"] }
		].forEach(function (target) {
			frontendFingerprintFiles(target.root, target.suffixes, mutableEntries, mutableVisited);
		});
		mutableEntries.sort();
		return { stable: stableFingerprint, mutable: mutableEntries };
	}

	function frontendDocumentFingerprint(source, drafts, sourceFile, resourceRoot, projectRoot, request) {
		return sha256Hex([
			source,
			JSON.stringify(drafts || {}),
			JSON.stringify(request && request.sourceRemovals || []),
			fileFingerprint(engineModuleFile("source-attribute-name-codec.js")),
			frontendDocumentDependenciesFingerprint(sourceFile, resourceRoot, projectRoot)
		].join("\n"));
	}

	function invalidateFrontendDocumentCaches() {
		runtimeState.frontendDependencyFingerprints = {};
		cacheUtils().clearBoundedMap(runtimeState.caches.frontendDocuments);
		cacheUtils().clearBoundedMap(runtimeState.caches.frontendBindingContexts);
		cacheUtils().clearBoundedMap(runtimeState.caches.frontendBindingCandidates);
	}

	function clearPersistentFrontendDocuments() {
		invalidateFrontendDocumentCaches();
		var directory = frontendDocumentCacheDir();
		try {
			if (directory.isDirectory()) {
				FileUtils.deleteDirectory(directory);
			}
		} catch (e) {
			runtimeState.persistentFrontendDocuments.errors++;
		}
		runtimeState.persistentFrontendDocuments.hits = 0;
		runtimeState.persistentFrontendDocuments.misses = 0;
		runtimeState.persistentFrontendDocuments.writes = 0;
		runtimeState.persistentFrontendDocuments.pruned = false;
	}

	function applyFlowSvelteSourceMutationRequest(request) {
		invalidateFrontendDocumentCaches();
		var sourcePath = String(request.sourceFile || request.sourcePath || "");
		var sourceFile = frontendRequestSourceFile(request, request.source === undefined || request.source === null);
		var source = request.source !== undefined && request.source !== null
			? String(request.source)
			: sourceView(request).read(sourceFile);
		var mutations = request.mutations || (request.mutation ? [request.mutation] : []);
		if (mutations.length === 0) {
			raise("MISSING_FRONTEND_MUTATION", "Frontend source mutation requires mutation or mutations.");
		}
		var results = [];
		for (var i = 0; i < mutations.length; i++) {
			var result = applyOneFlowSvelteSourceMutation(request, source, mutations[i], sourceFile, sourcePath);
			source = String(result.source || "");
			results.push({
				ok: result.ok === true,
				target: result.target || "flowSvelte",
				mutation: result.mutation || mutations[i],
				debug: result.debug || null
			});
			var parameterType = frontendCallParameterTypeMutation(request, source, result.mutation || mutations[i], sourceFile);
			if (parameterType) {
				source = String(applyOneFlowSvelteSourceMutation(request, source, parameterType, sourceFile, sourcePath).source || "");
				results[results.length - 1].followUp = parameterType;
			}
		}
		var out = {
			ok: true,
			source: source,
			sourceFile: String(sourceFile.getAbsolutePath()),
			mutationCount: mutations.length,
			mutations: mutations,
			results: results
		};
		if (mutations.length === 1) {
			out.mutation = results[0].mutation;
			if (out.mutation.op === "paste") {
				out.selectionMutationPath = out.mutation.path + "[" + out.mutation.index + "]";
			}
			out.target = results[0] && results[0].target || "flowSvelte";
			if (results[0] && results[0].debug) {
				out.debug = results[0].debug;
			}
		}
		if (request.authoringRootPath) {
			try {
				var projectionDrafts = Object.assign({}, frontendSourceDrafts(request));
				projectionDrafts[String(sourceFile.getCanonicalPath())] = source;
				// The provider uses lexical file identities (also through workspace links).
				// Its project scan must see the draft under the identity sent to the CLI.
				projectionDrafts[String(sourceFile.getAbsoluteFile().toPath().normalize())] = source;
				var projectionSourceFile = sourceFile;
				if (String(sourceFile.getName()).endsWith(".flow.css")) {
					var projectionInfo = frontbuilderSettingsForRequest(request);
					var configuredModel = frontendModelPath(request, projectionInfo);
					if (configuredModel && configuredModel.isFile()) {
						projectionSourceFile = configuredModel.getCanonicalFile();
					}
				}
				var projectionRequest = Object.assign({}, request, {
					sourceFile: String(projectionSourceFile.getAbsolutePath()),
					sourcePath: String(projectionSourceFile.getAbsolutePath()),
					sourceDrafts: projectionDrafts,
					frontendSourceDrafts: projectionDrafts,
					includeBindings: false
				});
				if (projectionSourceFile !== sourceFile) {
					delete projectionRequest.source;
				} else {
					projectionRequest.source = source;
				}
				var projectedDocument = describeFrontendDocument(projectionRequest);
				out.authoringTree = flowTreeService().authoringSourceTreeRequest({
					sourceFile: String(sourceFile.getAbsolutePath()),
					sourcePath: String(sourceFile.getAbsolutePath()),
					authoringRootPath: String(request.authoringRootPath),
					document: projectedDocument,
					documentTree: projectedDocument && projectedDocument.tree,
					request: request
				}, flowTreeServiceEnv());
			} catch (projectionError) {
				out.authoringTree = {
					ok: false,
					target: "authoringSource",
					children: [],
					error: {
						code: "AUTHORING_SOURCE_PROJECTION_FAILED",
						message: String(projectionError && projectionError.message || projectionError)
					}
				};
			}
		}
		return out;
	}

	// The inputs the requestable of a call of the page declares, null when it is none or cannot be read here, and the
	// names the call sends already.
	function frontendCallInputs(request, document, callPath) {
		var call = null, sent = [];
		(function visit(node) {
			var path = String(node && node.sourceMutationPath || "");
			if (path === callPath) call = node;
			if (path.indexOf(callPath + ".slots.variables.children[") === 0 && node.props && node.props.name !== undefined) sent.push(String(node.props.name));
			(node && node.children || []).forEach(visit);
		})(document && document.tree || {});
		var requestable = call && String(call.sourceKind || "") === "callSequence" && call.props ? String(call.props.requestable || "").trim() : "";
		var contract = requestable ? requestableInputContract(requestable, request) : null;
		return { inputs: contract && (contract.inputs || contract.schema && contract.schema.properties) || null, sent: sent };
	}

	// A parameter the palette adds to a call is the first input its requestable declares and the call does not send
	// yet, with its type: the palette names it "variable", which nothing receives.
	function frontendAddedCallParameter(request, document, mutation) {
		var match = /^(.*)\.slots\.variables\.children$/.exec(String(mutation.path || ""));
		var value = mutation.value;
		if (!match || !value || value.tag !== "Variable" || value.name !== "variable") {
			return mutation;
		}
		try {
			var call = frontendCallInputs(request, document, match[1]);
			var name = Object.keys(call.inputs || {}).filter(function (input) { return call.sent.indexOf(input) < 0; })[0];
			if (!name) {
				return mutation;
			}
			var type = call.inputs[name] && call.inputs[name].type;
			return Object.assign({}, mutation, { value: Object.assign({}, value, { name: name },
				["string", "number", "integer", "boolean", "object", "array"].indexOf(type) >= 0 ? { type: type } : {}) });
		} catch (unavailable) {
			return mutation;
		}
	}

	// A parameter of a call named after an input its requestable declares takes the type of that input: choosing the
	// name among the proposals also writes its type (type="number"), and the provider then stores the value typed
	// for it as a number or a boolean. The second mutation to apply after the name was written, or null: another
	// property, a name that is not declared, a type already right, a requestable that cannot be read here.
	function frontendCallParameterTypeMutation(request, source, mutation, sourceFile) {
		var match = mutation && String(mutation.op || "replace") === "replace" && typeof mutation.value === "string"
			? /^((.*)\.slots\.variables\.children\[\d+\])\.props\.name$/.exec(String(mutation.path || "")) : null;
		if (!match) {
			return null;
		}
		try {
			var document = describeFrontendDocument(Object.assign({}, request, {
				source: source, sourceFile: String(sourceFile.getAbsolutePath()),
				sourcePath: String(sourceFile.getAbsolutePath()), sourceTree: true, includeBindings: false
			}));
			var variable = null;
			(function visit(node) {
				if (String(node && node.sourceMutationPath || "") === match[1]) variable = node;
				(node && node.children || []).forEach(visit);
			})(document && document.tree || {});
			var inputs = frontendCallInputs(request, document, match[2]).inputs;
			if (!inputs || !variable) {
				return null;
			}
			var input = inputs && Object.prototype.hasOwnProperty.call(inputs, mutation.value) ? inputs[mutation.value] : null;
			var type = input && typeof input.type === "string" ? input.type : "";
			return ["string", "number", "integer", "boolean", "object", "array"].indexOf(type) >= 0 &&
				String(variable.props && variable.props.type || "") !== type
				? { op: "replace", path: match[1] + ".props.type", value: type } : null;
		} catch (unavailable) {
			return null;
		}
	}

	function applyOneFlowSvelteSourceMutation(request, source, mutation, sourceFile, sourcePath) {
		mutation = mutation || {};
		var op = String(mutation.op || "");
		var inserting = (op === "append" || op === "insert" || op === "paste") && String(mutation.path || "").indexOf("frontAst") === 0;
		var wrapping = op === "wrap";
		var replacing = frontAstStructuralReplacement(mutation);
		var editingNode = (op === "delete" || op === "remove" || op === "setEnabled")
			&& String(mutation.path || "").indexOf("frontAst") === 0;
		var insertionTarget;
		var documentRequest;
		if (op === "move" || inserting || wrapping || replacing || editingNode) {
			documentRequest = Object.assign({}, request, {
				source: source, sourceFile: String(sourceFile.getAbsolutePath()),
				sourcePath: String(sourceFile.getAbsolutePath()), sourceTree: true, includeBindings: false
			});
			var document = describeFrontendDocument(documentRequest);
			var contractRequest = Object.assign({}, mutation, {
				sourcePath: String(sourceFile.getAbsolutePath())
			});
			if (inserting) {
				insertionTarget = flowTreeService().authoringInsertTargetFromTreeRequest(contractRequest,
					document && document.tree, flowTreeServiceEnv());
				mutation = Object.assign({}, mutation, { path: insertionTarget.path, index: insertionTarget.index });
				if (op !== "paste") mutation = frontendAddedCallParameter(request, document, mutation);
			} else if (wrapping || replacing) {
				contractRequest.paths = wrapping ? mutation.paths || [mutation.from || mutation.source || mutation.path] : [mutation.path];
				insertionTarget = flowTreeService().authoringReplaceSelectionTargetFromTreeRequest(contractRequest,
					document && document.tree, flowTreeServiceEnv());
				mutation = wrapping ? Object.assign({}, mutation, { paths: insertionTarget.paths }) : mutation;
			} else if (editingNode) {
				var selected = flowTreeService().authoringReplaceSelectionTargetFromTreeRequest(
					Object.assign({}, contractRequest, { paths: [mutation.path] }), document && document.tree, flowTreeServiceEnv());
				mutation = Object.assign({}, mutation, { path: selected.paths[0] });
			} else {
				var validated = flowTreeService().authoringMoveFromTreeRequest(contractRequest,
					document && document.tree, flowTreeServiceEnv());
				mutation = Object.assign({}, mutation, { from: validated.from, path: validated.path });
				// The writer must use the exact identity that the common contract validated.
				delete mutation.fromId;
			}
		}
		var resourceRoot = frontendSvelteResourceRoot(request);
		var sourceTemp = File.createTempFile("c8o-flow-svelte-source-", ".flow.svelte");
		var mutationTemp = File.createTempFile("c8o-flow-svelte-mutation-", ".json");
		var draftsTemp = File.createTempFile("c8o-flow-svelte-drafts-", ".json");
		try {
			FileUtils.writeStringToFile(sourceTemp, source, "UTF-8");
			FileUtils.writeStringToFile(mutationTemp, JSON.stringify(mutation), "UTF-8");
			FileUtils.writeStringToFile(draftsTemp, JSON.stringify(frontendSourceDrafts(request)), "UTF-8");
			var projectRoot = fileForProjectPath(new File("."), request.projectDir || "") || projectDir() || new File(".");
			var cliArgs = [
				"--source-file", String(sourceFile.getAbsolutePath()),
				"--source-input", String(sourceTemp.getAbsolutePath()),
				"--mutation", String(mutationTemp.getAbsolutePath()),
				"--drafts", String(draftsTemp.getAbsolutePath()),
				"--source-removals", JSON.stringify(request.sourceRemovals || []),
				"--flow-source-root", sourcePaths().root,
				"--source-codec-file", String(engineModuleFile("source-attribute-name-codec.js").getAbsolutePath()),
				"--resource-root", String(resourceRoot.getAbsolutePath()),
				"--project-root", String(projectRoot.getAbsolutePath()),
				"--project-name", projectNameForRoot(projectRoot) || currentProjectName(request)
			].concat(frontendReferenceCliArgs(projectRoot, resourceRoot));
			var documentCacheKey = "";
			try {
				// the companion mutates the document it described for this content, saved or not since
				documentCacheKey = frontendDocumentReuseKey(source, frontendSourceDrafts(request), sourceFile, resourceRoot, projectRoot, request);
			} catch (reuseKeyError) {
				documentCacheKey = "";
			}
			var result = frontendRunSourceMutation(resourceRoot, cliArgs, frontendCatalogCacheKey(request), documentCacheKey);
			if (!result || result.ok !== true || typeof result.source !== "string") {
				var error = new Error("Svelte source mutation did not return a valid source.");
				error.code = "FRONTEND_SOURCE_MUTATION_INVALID_RESULT";
				error.hint = "Check src-builder/sourceMutateCli.ts output for " + sourcePath + ".";
				throw error;
			}
			if (insertionTarget) {
				// Render only a draft, then obtain its real descriptor-backed AST. Never
				// trust clipboard traits/slots as a substitute for the provider contract.
				var proposed = describeFrontendDocument(Object.assign({}, documentRequest, { source: result.source }));
				flowTreeService().authoringProposedSubtreeFromTreeRequest(Object.assign({}, insertionTarget, {
					sourcePath: String(sourceFile.getAbsolutePath())
				}), proposed && proposed.tree, flowTreeServiceEnv());
			}
			return {
				ok: true,
				source: result.source,
				sourceFile: String(sourceFile.getAbsolutePath()),
				mutation: mutation
			};
		} finally {
			try {
				sourceTemp["delete"]();
			} catch (e1) {
			}
			try {
				mutationTemp["delete"]();
			} catch (e2) {
			}
			try { draftsTemp["delete"](); } catch (e3) {}
		}
	}

	function frontAstStructuralReplacement(mutation) {
		var path = String(mutation.path || "");
		return (mutation.op === "replace" || mutation.op === "set")
			&& /^frontAst.*\[\d+\]$/.test(path) && path.indexOf(".props") < 0
			&& !frontAstPropertyPayload(mutation.value);
	}

	function frontAstPropertyPayload(value) {
		if (!value || typeof value !== "object" || Array.isArray(value)) {
			return false;
		}
		var structural = { tag: true, attrs: true, children: true, slots: true, selfClosing: true };
		return Object.keys(value).every(function (key) {
			return structural[key] !== true;
		});
	}

	function frontendSvelteResourceRoot(request) {
		var config = projectEngineDefinitionForRequest(request).config || {};
		var entries = frontendCatalogService().frontbuilderSettings(config) || [];
		var projectRoot = fileForProjectPath(new File("."), request.projectDir || "") || projectDir() || new File(".");
		var fallback = null;
		for (var i = 0; i < entries.length; i++) {
			var entry = entries[i] || {};
			var settings = entry.settings || {};
			var target = String(settings.target || "");
			var name = String(entry.name || "");
			if (target && target !== "svelte5" && name !== "svelte") {
				continue;
			}
			var root = fileForProjectPath(projectRoot, settings.resourceRoot || sourcePaths().path("frontbuilder/svelte"));
			if (!fallback) {
				fallback = root;
			}
			if (root && root.isDirectory() &&
				new File(root, "src-builder/frontDocumentCli.ts").isFile()) {
				return root;
			}
		}
		if (fallback) {
			return frontendSvelteToolRoot(fallback, "src-builder/frontDocumentCli.ts");
		}
		return frontendSvelteToolRoot(
			fileForProjectPath(projectRoot, sourcePaths().path("frontbuilder/svelte")),
			"src-builder/frontDocumentCli.ts"
		);
	}

	// Node keeps the compiled code of the provider between its starts (after a restart of the engine, the document
	// server parses its bundle again otherwise); Node checks the source of each entry, a stale entry is compiled again.
	function frontendNodeCompileCache(builder) {
		var env = builder.environment();
		if (env.containsKey("NODE_COMPILE_CACHE") || env.containsKey("NODE_DISABLE_COMPILE_CACHE")) {
			return;
		}
		var workspace = workspaceDir();
		var dir = workspace
			? new File(workspace, "cache/flow-node-compile")
			: new File(JavaSystem.getProperty("java.io.tmpdir"), "convertigo-flow-cache/flow-node-compile");
		if (dir.isDirectory() || dir.mkdirs()) {
			env.put("NODE_COMPILE_CACHE", String(dir.getAbsolutePath()));
		}
	}

	function frontendProcessBuilder(args, cwd) {
		var pb = new Packages.java.lang.ProcessBuilder(javaStringList(args));
		pb.directory(cwd);
		pb.redirectErrorStream(true);
		var env = pb.environment();
		env.remove("npm_config_prefix");
		env.remove("NPM_CONFIG_PREFIX");
		var executableFile = new File(args[0]);
		var executableParent = executableFile.getParentFile();
		if (executableParent) {
			env.put("PATH", String(executableParent.getAbsolutePath()) + File.pathSeparator + String(Packages.java.lang.System.getenv("PATH") || ""));
		}
		return pb;
	}

	// The catalog (components, UI blocks, traits, blocks) reads no page: the drafts of the routes are left out of its
	// key, or every page edit would load the whole catalog again in the mutation, the description and the generation.
	function frontendCatalogCacheKey(request) {
		return withActiveRequest(withoutRouteDrafts(request), function () {
			var catalogFingerprint = frontendCatalogFingerprintForRequest(currentActiveRequest());
			return catalogFingerprint ? sha256Hex(catalogFingerprint + "\n" + blocksCacheKey()) : "";
		});
	}

	var ROUTE_SOURCE_PATH = /[\/\\]src[\/\\]routes[\/\\]/;

	function withoutRouteDrafts(request) {
		request = request || {};
		var copy = Object.assign({}, request);
		["sourceDrafts", "frontendSourceDrafts", "drafts"].forEach(function (key) {
			var drafts = request[key];
			if (drafts && typeof drafts === "object" && !Array.isArray(drafts)) {
				copy[key] = {};
				Object.keys(drafts).forEach(function (path) {
					if (!ROUTE_SOURCE_PATH.test(path)) {
						copy[key][path] = drafts[path];
					}
				});
			}
		});
		if (Array.isArray(request.sourceRemovals)) {
			copy.sourceRemovals = request.sourceRemovals.filter(function (path) {
				return !ROUTE_SOURCE_PATH.test(String(path));
			});
		}
		return copy;
	}

	// A source mutation runs in the warm document server (same provider, same
	// contract as sourceMutateCli.ts). Starting a Node process per Disable/Enable or
	// property edit cost most of the action time. The one-shot CLI stays the fallback
	// for a server that cannot serve the operation (older provider, transport failure);
	// a mutation the provider rejects is reported, never retried.
	function frontendRunSourceMutation(resourceRoot, cliArgs, catalogCacheKey, documentCacheKey) {
		if (catalogCacheKey) {
			try {
				// FRONTBUILDER_DOCUMENT_REUSE_KEY: an environment variable an older provider ignores
				return frontendRunDocumentServer(resourceRoot, cliArgs.concat(["--catalog-cache-key", catalogCacheKey]), "mutate",
					documentCacheKey ? { env: { FRONTBUILDER_DOCUMENT_REUSE_KEY: String(documentCacheKey) } } : undefined);
			} catch (catalogKeyError) {
				// A real mutation error stands; a provider predating the shared catalog key
				// (unknown option) or an unavailable server falls back to the plain request.
				var catalogKeyMessage = String(catalogKeyError && catalogKeyError.message || catalogKeyError);
				if (catalogKeyError && catalogKeyError.frontendDocumentResponse === true
						&& !/Unknown (option|document server operation)/.test(catalogKeyMessage)) {
					throw catalogKeyError;
				}
			}
		}
		try {
			return frontendRunDocumentServer(resourceRoot, cliArgs, "mutate");
		} catch (serverError) {
			var message = String(serverError && serverError.message || serverError);
			var unsupported = /Unknown (option|document server operation)/.test(message);
			if (serverError && serverError.frontendDocumentResponse === true && !unsupported) {
				var mutationError = new Error("Svelte source mutate failed.\n" + message);
				mutationError.code = "FRONTEND_SOURCE_MUTATION_FAILED";
				mutationError.hint = "Check the Studio log for the Svelte source mutation command.";
				throw mutationError;
			}
			runtimeState.frontendDocumentServerStats.fallbacks++;
			frontendStudioLog("[Svelte source mutate] Document server unavailable, using the one-shot CLI: " + message, true);
			var output = frontendRunProviderOneShot(resourceRoot, "src-builder/sourceMutateCli.ts", cliArgs,
				"Svelte source mutate", "__C8O_FLOW_SOURCE_MUTATION__");
			return frontendMarkedJson(output, "__C8O_FLOW_SOURCE_MUTATION__");
		}
	}

	function frontendRunOneShot(args, cwd, label) {
		var pb = frontendProcessBuilder(args, cwd);
		frontendStudioLog("[" + label + "] > " + args.join(" "));
		var process = pb.start();
		var output = frontendReadProcessOutput(process.getInputStream(), label);
		var exitCode = process.waitFor();
		if (exitCode !== 0) {
			var error = new Error(label + " failed with exit code " + exitCode + ".\n" + output);
			error.code = "FRONTEND_SOURCE_MUTATION_FAILED";
			error.hint = "Check the Studio log for the Svelte source mutation command.";
			throw error;
		}
		return output;
	}

	function frontendRunProviderOneShot(resourceRoot, script, args, label, marker) {
		var selection = frontendProviderCommand(resourceRoot, script, args);
		try {
			var output = frontendRunOneShot(selection.command, selection.toolRoot, label);
			if (marker) {
				var marked = null;
				try {
					marked = frontendMarkedJson(output, marker);
				} catch (parseError) {
					parseError.code = "FRONTEND_PROVIDER_PROTOCOL_INVALID";
					throw parseError;
				}
				if (!marked) {
					var protocolError = new Error(label + " did not emit " + marker + ".");
					protocolError.code = "FRONTEND_PROVIDER_PROTOCOL_INVALID";
					throw protocolError;
				}
			}
			return output;
		} catch (error) {
			if (selection.kind !== "compiled") {
				throw error;
			}
			frontendRejectProvider(selection, error);
			frontendStudioLog("[" + label + "] Precompiled provider failed; retrying with tsx: "
				+ String(error && error.message || error), true);
			return frontendRunOneShot(
				frontendTsxCommandForToolRoot(selection.toolRoot, script, args),
				selection.toolRoot,
				label + " tsx fallback"
			);
		}
	}

	function stopFrontendDocumentServer(server) {
		if (!server) {
			return;
		}
		try {
			server.writer.close();
		} catch (ignored1) {
		}
		try {
			server.reader.close();
		} catch (ignored2) {
		}
		try {
			var descendants = server.process.descendants().iterator();
			while (descendants.hasNext()) {
				descendants.next().destroyForcibly();
			}
			server.process.destroyForcibly();
		} catch (ignored3) {
		}
	}

	// Drop only companions whose process ended; live ones keep serving other scopes.
	function forgetDeadFrontendDocumentServers() {
		var registry = sharedDocumentServerRegistry();
		var keys = new Packages.java.util.ArrayList(registry.keySet()).iterator();
		while (keys.hasNext()) {
			var key = String(keys.next());
			var entry = key === "__startLock" ? null : registry.get(key);
			if (entry && !entry.get("process").isAlive()) {
				registry.remove(key, entry);
			}
		}
	}

	function startFrontendDocumentServer(resourceRoot) {
		var lockStartedAt = JavaSystem.nanoTime();
		var registry = sharedDocumentServerRegistry();
		var startLock = sharedDocumentServerStartLock(registry);
		startLock.lock();
		frontendPerformanceDuration("frontend.provider.start.lockWait", JavaSystem.nanoTime() - lockStartedAt);
		try {
			var phaseStartedAt = JavaSystem.nanoTime();
			var toolRoot = frontendSvelteToolRoot(resourceRoot, "src-builder/frontDocumentCli.ts");
			frontendPerformanceDuration("frontend.provider.start.toolRoot", JavaSystem.nanoTime() - phaseStartedAt);
			var key = canonicalPath(toolRoot);
			phaseStartedAt = JavaSystem.nanoTime();
			var selection = frontendProviderCommand(resourceRoot, "src-builder/frontDocumentCli.ts", ["--server"]);
			frontendPerformanceDuration("frontend.provider.start.selection", JavaSystem.nanoTime() - phaseStartedAt);
			var existingEntry = registry.get(key);
			var existing = existingEntry ? documentServerView(existingEntry, selection) : null;
			if (existing && existing.process.isAlive() && existing.providerKey === selection.key) {
				runtimeState.frontendDocumentServerStats.reuses++;
				return existing;
			}
			if (existing) {
				registry.remove(key);
				stopFrontendDocumentServer(existing);
			}
			// a provider bundle carrying its packages starts with no node_modules: no npm install before the first
			// document of an engine (the tsx fallback installs them when the bundle fails)
			if (!(selection.kind === "compiled" && selection.selfContained === true)) {
				phaseStartedAt = JavaSystem.nanoTime();
				ensureFrontendDocumentDependencies(toolRoot);
				frontendPerformanceDuration("frontend.provider.start.dependencies", JavaSystem.nanoTime() - phaseStartedAt);
				phaseStartedAt = JavaSystem.nanoTime();
				selection = frontendProviderCommand(resourceRoot, "src-builder/frontDocumentCli.ts", ["--server"]);
				frontendPerformanceDuration("frontend.provider.start.selectionAfterDependencies", JavaSystem.nanoTime() - phaseStartedAt);
			}
			var args = selection.command;
			frontendStudioLog("[Svelte front document server] > " + args.join(" "));
			var process;
			try {
				phaseStartedAt = JavaSystem.nanoTime();
				var serverBuilder = frontendProcessBuilder(args, toolRoot);
				serverBuilder.environment().put("FLOW_FRONT_DOCUMENT_IDLE_MS", "0");
				frontendNodeCompileCache(serverBuilder);
				process = serverBuilder.start();
				frontendPerformanceDuration("frontend.provider.start.process", JavaSystem.nanoTime() - phaseStartedAt);
			} catch (launchError) {
				launchError.frontendProviderSelection = selection;
				throw launchError;
			}
			var entry = new Packages.java.util.concurrent.ConcurrentHashMap();
			entry.put("process", process);
			entry.put("writer", new Packages.java.io.BufferedWriter(new Packages.java.io.OutputStreamWriter(process.getOutputStream(), "UTF-8")));
			entry.put("reader", new Packages.java.io.BufferedReader(new Packages.java.io.InputStreamReader(process.getInputStream(), "UTF-8")));
			entry.put("lock", new Packages.java.util.concurrent.locks.ReentrantLock());
			entry.put("sequence", new Packages.java.util.concurrent.atomic.AtomicLong());
			entry.put("providerKey", String(selection.key));
			registry.put(key, entry);
			var server = documentServerView(entry, selection);
			runtimeState.frontendDocumentServerStats.starts++;
			runtimeState.frontendDocumentServerStats.lastError = "";
			return server;
		} finally {
			startLock.unlock();
		}
	}

	var FRONTEND_COMPANION_REQUEST_TIMEOUT_MS = 30000;
	var FRONTEND_COMPANION_GENERATE_TIMEOUT_MS = 600000;

	function frontendRunDocumentServer(resourceRoot, cliArgs, op, options) {
		options = options || {};
		var phaseStartedAt = JavaSystem.nanoTime();
		var server = startFrontendDocumentServer(resourceRoot);
		frontendPerformanceDuration("frontend.provider.request.server", JavaSystem.nanoTime() - phaseStartedAt);
		phaseStartedAt = JavaSystem.nanoTime();
		server.lock.lock();
		frontendPerformanceDuration("frontend.provider.request.queueWait", JavaSystem.nanoTime() - phaseStartedAt);
		try {
			var id = "doc-" + String(server.sequence.incrementAndGet());
			phaseStartedAt = JavaSystem.nanoTime();
			var message = { id: id, args: cliArgs };
			if (op) message.op = op;
			if (options.env) message.env = options.env;
			server.writer.write(JSON.stringify(message));
			server.writer.newLine();
			server.writer.flush();
			frontendPerformanceDuration("frontend.provider.request.write", JavaSystem.nanoTime() - phaseStartedAt);
			var deadline = new Date().getTime() + Number(options.timeoutMs || FRONTEND_COMPANION_REQUEST_TIMEOUT_MS);
			var responseStartedAt = JavaSystem.nanoTime();
			var readyAt = 0;
			while (new Date().getTime() < deadline) {
				if (server.reader.ready()) {
					var line = server.reader.readLine();
					if (line === null) {
						break;
					}
					line = String(line);
					if (line.indexOf("__C8O_FRONT_DOCUMENT_READY__") === 0) {
						readyAt = JavaSystem.nanoTime();
						frontendPerformanceDuration("frontend.provider.request.startup", readyAt - responseStartedAt);
						try {
							var ready = JSON.parse(line.substring("__C8O_FRONT_DOCUMENT_READY__".length));
							frontendPerformanceDuration("frontend.provider.node.startup",
								Number(ready.uptimeMs || 0) * 1000000);
						} catch (ignoredReady) {
						}
						continue;
					}
					if (line.indexOf("__C8O_FRONT_DOCUMENT_PROFILE__") === 0) {
						try {
							var providerProfile = JSON.parse(line.substring("__C8O_FRONT_DOCUMENT_PROFILE__".length));
							if (String(providerProfile.id || "") === id) {
								var providerPhases = providerProfile.phases || {};
								Object.keys(providerPhases).forEach(function (name) {
									var duration = Number(providerPhases[name]);
									if (/^[A-Za-z][A-Za-z0-9.]*Ms$/.test(name) && isFinite(duration) && duration >= 0) {
										frontendPerformanceDuration("frontend.provider.node." + name.replace(/Ms$/, ""),
											duration * 1000000);
									}
								});
							}
						} catch (ignoredProfile) {
						}
						continue;
					}
					if (line.indexOf("__C8O_FRONT_DOCUMENT__") !== 0) {
						frontendStudioLog("[Svelte front document server] " + line);
						continue;
					}
					var responseText = line.substring("__C8O_FRONT_DOCUMENT__".length);
					var response = JSON.parse(responseText);
					if (String(response.id || "") !== id) {
						continue;
					}
					frontendPerformanceDuration("frontend.provider.request.response", JavaSystem.nanoTime() - responseStartedAt);
					if (readyAt) {
						frontendPerformanceDuration("frontend.provider.request.afterReady", JavaSystem.nanoTime() - readyAt);
					}
					if (response.error) {
						var responseError = new Error(String(response.error));
						responseError.frontendDocumentResponse = true;
						throw responseError;
					}
					if (op === "mutate" || op === "generate") {
						if (!response.result || typeof response.result !== "object") {
							throw new Error("Svelte front document server returned an invalid " + op + " result.");
						}
						return response.result;
					}
					if (!response.result || !response.result.model) {
						throw new Error("Svelte front document server returned an invalid model.");
					}
					if (options.capture) {
						// the text as answered: the persistent cache keeps it without serializing the document again
						options.capture.text = responseText;
					}
					return response.result;
				}
				if (!server.process.isAlive()) {
					break;
				}
				Packages.java.lang.Thread.sleep(20);
			}
			throw new Error("Svelte front document server did not answer within 30 seconds.");
		} catch (error) {
			error.frontendProviderSelection = server.providerSelection;
			throw error;
		} finally {
			server.lock.unlock();
		}
	}

	function frontendDescribeDocument(resourceRoot, cliArgs, env, capture) {
		try {
			return frontendRunDocumentServer(resourceRoot, cliArgs, undefined, { env: env || undefined, capture: capture });
		} catch (e) {
			runtimeState.frontendDocumentServerStats.errors++;
			runtimeState.frontendDocumentServerStats.lastError = String(e && e.message || e);
			if (e && e.frontendDocumentResponse === true) {
				throw e;
			}
			var failedSelection = e && e.frontendProviderSelection;
			if (failedSelection && failedSelection.kind === "compiled") {
				frontendRejectProvider(failedSelection, e);
				frontendStudioLog("[Svelte front document server] Precompiled provider failed; retrying with tsx: "
					+ String(e && e.message || e), true);
			}
			var cause = String(e && e.message || e);
			frontendStudioLog("[Svelte front document server] failed, retrying with a Node process: " + cause, true);
			forgetDeadFrontendDocumentServers();
			runtimeState.frontendDocumentServerStats.fallbacks++;
			var toolRoot = failedSelection && failedSelection.toolRoot
				? failedSelection.toolRoot
				: frontendSvelteToolRoot(resourceRoot, "src-builder/frontDocumentCli.ts");
			try {
				// the packages of the builder first: without them, npm would download tsx (with a local working
				// directory, they are gone after a restart until installed again)
				if (!new File(toolRoot, "node_modules/tsx/dist/cli.mjs").isFile()) {
					ensureFrontendDocumentDependencies(toolRoot);
				}
				var args = frontendTsxCommandForToolRoot(toolRoot, "src-builder/frontDocumentCli.ts", cliArgs);
				var output = frontendRunOneShot(args, toolRoot, "Svelte front document tsx fallback");
				return frontendMarkedJson(output, "__C8O_FRONT_DOCUMENT__");
			} catch (fallbackError) {
				var error = new Error("Svelte front document failed: " + cause + "\nThen: "
					+ String(fallbackError && fallbackError.message || fallbackError));
				error.code = fallbackError && fallbackError.code || "FRONTEND_DOCUMENT_FAILED";
				error.hint = fallbackError && fallbackError.hint || "Check the Studio log for the Svelte front document.";
				throw error;
			}
		}
	}

	function frontendReadProcessOutput(stream, label) {
		var BufferedReader = Packages.java.io.BufferedReader;
		var InputStreamReader = Packages.java.io.InputStreamReader;
		var reader = new BufferedReader(new InputStreamReader(stream, "UTF-8"));
		var lines = [];
		try {
			var line;
			while ((line = reader.readLine()) !== null) {
				line = String(line);
				lines.push(line);
				if (line.indexOf("__C8O_") !== 0) {
					frontendStudioLog("[" + label + "] " + line);
				}
			}
		} finally {
			reader.close();
		}
		return lines.join("\n");
	}

	function frontendMarkedJson(output, marker) {
		var lines = String(output || "").split(/\r?\n/);
		for (var i = lines.length - 1; i >= 0; i--) {
			var index = lines[i].indexOf(marker);
			if (index >= 0) {
				return JSON.parse(lines[i].substring(index + marker.length));
			}
		}
		return null;
	}


	var localGeneratedSchemas = new ConcurrentHashMap();

	function generatedSchemaRegistry() {
		return sharedServerJavaMap("flow.engine.generatedOutputSchemas.v1", localGeneratedSchemas);
	}
	var localGeneratedDependencies = new ConcurrentHashMap();
	var localGeneratedSchemaSignal = new ConcurrentHashMap();
	function generatedSchemaEpoch() {
		var signals = sharedServerJavaMap("flow.engine.generatedSchemaSignal.v1", localGeneratedSchemaSignal);
		if (signals.get("epoch") == null) signals.putIfAbsent("epoch", new Packages.java.util.concurrent.atomic.AtomicLong());
		return signals.get("epoch");
	}
	function generatedSchemaGeneration() {
		return String(FlowEngineBridge.cacheGeneration()) + ":" + String(FlowEngineBridge.dataGeneration()) + ":" + String(generatedSchemaEpoch().get());
	}
	function generatedSchemaDependencies() {
		var root = canonicalPath(projectDir()), generation = generatedSchemaGeneration();
		var registry = sharedServerJavaMap("flow.engine.generatedSchemaDependencies.v1", localGeneratedDependencies);
		var key = canonicalPath(engineDir()) + "\n" + root, now = Number(JavaSystem.currentTimeMillis());
		var saved = registry.get(key), previous = saved == null ? null : JSON.parse(String(saved));
		if (previous && previous.generation === generation && now >= previous.at && now - previous.at < 1000) return previous;
		var lock = sharedLock("generatedSchemaDependencies:" + key);
		lock.lock();
		try {
			now = Number(JavaSystem.currentTimeMillis());
			saved = registry.get(key); previous = saved == null ? null : JSON.parse(String(saved));
			if (previous && previous.generation === generation && now >= previous.at && now - previous.at < 1000) return previous;
			var config = [loadProjectEngineDefinition(), projectConfigService().parentConfigs(projectConfigEnv())];
			var parts = [engineCodeFingerprint(), blocksCacheKey(), typesCacheKey(), directoryFingerprint(projectSchemasDir()),
				directoryFingerprint(new File(projectDir(), sourcePaths().path("fragments"))),
				directoryFingerprint(new File(engineDir(), "fragments")), JSON.stringify(config)];
			referencedProjectRoots(sourcePaths().path("fragments")).forEach(function (reference) {
				parts.push(directoryFingerprint(new File(reference, sourcePaths().path("fragments"))));
			});
			var next = { generation: generation, at: Number(JavaSystem.currentTimeMillis()), fingerprint: sha256Hex(parts.join("\n")) };
			if (generation === generatedSchemaGeneration()) {
				registry.put(key, new JavaString(JSON.stringify(next)));
				while (registry.size() > 64) { var keys = registry.keySet().iterator(); if (keys.hasNext()) registry.remove(keys.next()); else break; }
			}
			return next;
		} finally { lock.unlock(); }
	}
	function generatedSchemaIdentity(request, blocks) {
		if (!projectDir()) return null;
		var root = canonicalPath(projectDir()), name = String(request.flowQName || request.flowName || request.name || "");
		if (!name) return null;
		var dependencies = generatedSchemaDependencies();
		return { key: root + "\n" + name, generation: dependencies.generation,
			fingerprint: sha256Hex(dependencies.fingerprint + "\n" + String(request.flowSource) + "\n" + JSON.stringify(request.tagContext || {})) };
	}
	function outputSchemaRequest(request, blocks) {
		return loadEngineModule("flow-output-schema-cache.js").run(request, {
			identity: function (value) { return generatedSchemaIdentity(value, blocks); },
			valid: function (identity) { return identity.generation === generatedSchemaGeneration(); },
			read: function (key) { return generatedSchemaRegistry().get(key); },
			write: function (key, encoded) {
				var cache = generatedSchemaRegistry();
				// Only Java strings cross Rhino scopes/threads; readers get independent JSON.
				cache.put(key, new JavaString(encoded));
				while (cache.size() > 256) { var keys = cache.keySet().iterator(); if (keys.hasNext()) cache.remove(keys.next()); else break; }
			},
			count: function (name) { executionState().generatedSchemaStats[name]++; },
			capture: function (capture, build) {
				var previous = executionState().generatedSchemaCapture; executionState().generatedSchemaCapture = capture;
				try { return build(); } finally { executionState().generatedSchemaCapture = previous; }
			}
		}, function () { return flowTreeService().outputSchemaRequest(request, blocks || loadBlocks(), flowTreeServiceEnv()); });
	}
	function nodeOutputSchemaRequest(request, blocks) {
		return flowTreeService().nodeOutputSchemaRequest(request, blocks, flowTreeServiceEnv());
	}

	function isFrontendTarget(request) {
		var target = request.targetObject || {};
		var kind = String(target.kind || "");
		var path = String(target.path || "");
		return kind.indexOf("frontend") === 0 || path === "frontends" || path.indexOf("frontends.") === 0;
	}

	function frontbuilderNameForTarget(request) {
		var payload = request.action && request.action.payload || {};
		var explicit = String(payload.builder || payload.builderName || request.builder || request.builderName || "").trim();
		if (explicit) {
			return explicit;
		}
		var target = request.targetObject || {};
		var path = String(target.path || "");
		var match = path.match(/^frontends\.([A-Za-z0-9_]+)/);
		if (match) {
			return match[1];
		}
		var sourcePath = String(payload.sourcePath || request.sourcePath || request.sourceFile || "");
		match = sourcePath.replace(/\\/g, "/").match(/\/libs\/flow\/frontbuilder\/([^/]+)\//);
		if (match) {
			return match[1];
		}
		var definition = target.definition || {};
		if (definition.id) {
			return String(definition.id);
		}
		var config = projectEngineDefinitionForRequest(request).config || {};
		var builders = frontendCatalogService().frontbuilderSettings(config);
		return builders.length === 1 ? builders[0].name : "";
	}

	function frontbuilderSettingsForRequest(request) {
		var config = projectEngineDefinitionForRequest(request).config || {};
		var name = frontbuilderNameForTarget(request);
		var root = config.frontbuilder || {};
		var settings = name && root[name] && typeof root[name] === "object" ? root[name] : {};
		return {
			name: name,
			settings: settings
		};
	}

	function fileForProjectPath(projectRoot, value) {
		var raw = String(value || "").trim();
		if (!raw) {
			return null;
		}
		var file = new File(raw);
		if (!file.isAbsolute()) {
			file = new File(projectRoot, raw);
		}
		return file.getCanonicalFile();
	}

	function frontendModelPath(request, info) {
		var payload = request.action && request.action.payload || {};
		var target = request.targetObject || {};
		var targetInfo = target.info || {};
		var projectRoot = fileForProjectPath(new File("."), request.projectDir || target.projectDir || "");
		var explicit = payload.modelPath || "";
		if (explicit) {
			return fileForProjectPath(projectRoot || new File("."), explicit);
		}
		var sources = [
			payload.sourcePath,
			request.sourcePath,
			request.sourceFile,
			targetInfo.sourcePath
		];
		// Synchronization consumes the whole builder model. Changed paths are
		// notification data, not model selectors (a moved/deleted path is absent).
		if (request.action && request.action.id === "frontbuilder.svelte.dev.sync") {
			sources = [];
		}
		for (var i = 0; i < sources.length; i++) {
			var source = String(sources[i] || "");
			var normalized = source.replace(/\\/g, "/");
			if (normalized.endsWith(".front.json") || normalized.endsWith("/+page.flow.svelte")) {
				return fileForProjectPath(projectRoot || new File("."), source);
			}
		}
		return fileForProjectPath(projectRoot || new File("."), info.settings.modelPath || "");
	}

	function frontendSourceDrafts(request) {
		var drafts = request && (request.sourceDrafts || request.frontendSourceDrafts || request.drafts) || {};
		return drafts && typeof drafts === "object" ? drafts : {};
	}

	function sourceView(request) {
		return loadEngineModule("source-working-copies.js").create(request, {
			File: File, FileUtils: FileUtils, readSourceFile: readSourceFile, hash: sha256Hex, canonicalPath: canonicalPathOf
		});
	}

	function frontendDraftCount(request) {
		return sourceView(request).count;
	}

	// A request without working copies has the empty fingerprint: it is read for each native block call (catalog key of
	// readOnlyBlockCatalog), so it does not build a source view to say so. Any other value keeps the view, which checks it.
	function hasNoSourceWorkingCopies(request) {
		if (!request) return true;
		var writes = request.sourceDrafts || request.frontendSourceDrafts || request.drafts, removals = request.sourceRemovals;
		if (removals && !(Array.isArray(removals) && removals.length === 0)) return false;
		if (!writes) return true;
		if (typeof writes !== "object" || Array.isArray(writes)) return false;
		for (var path in writes) {
			if (Object.prototype.hasOwnProperty.call(writes, path)) return false;
		}
		return true;
	}

	function sourceDraftsFingerprint() {
		var request = currentActiveRequest();
		return hasNoSourceWorkingCopies(request) ? "" : sourceView(request).fingerprint();
	}

	// The block catalog (blocks, types, traits and what they depend on) reads no executable Flow and no source of a
	// frontend builder: the working copies of the Flows, pages and components are left out of its key, or each edit of
	// one would load the whole catalog again, the core one included, for every call until it is saved (a frontend
	// code-set checks its source as a working copy). A working copy of a block, a type or a trait still changes it.
	function catalogSourceDraftsFingerprint() {
		var request = currentActiveRequest();
		return hasNoSourceWorkingCopies(request) ? "" : sourceView(withoutSourceDrafts(request, function (path) {
			return isFlowSourcePath(path) || isFrontendBuilderSourcePath(path);
		})).fingerprint();
	}

	function isFlowSourcePath(path) {
		return ("/" + String(path || "").replace(/\\/g, "/")).indexOf("/" + sourcePaths().flows + "/") !== -1;
	}

	function isFrontendBuilderSourcePath(path) {
		return ("/" + String(path || "").replace(/\\/g, "/")).indexOf("/" + sourcePaths().path("frontbuilder") + "/") !== -1;
	}

	// The working copies (writes and removals) a source view of the request holds, those of the excluded paths left out.
	function withoutSourceDrafts(request, excluded) {
		var writes = request.sourceDrafts || request.frontendSourceDrafts || request.drafts || {};
		var kept = {};
		if (writes && typeof writes === "object" && !Array.isArray(writes)) {
			Object.keys(writes).forEach(function (path) {
				if (!excluded(path)) {
					kept[path] = writes[path];
				}
			});
		} else {
			kept = writes;
		}
		var removals = request.sourceRemovals;
		return {
			sourceDrafts: kept,
			sourceRemovals: Array.isArray(removals) ? removals.filter(function (path) { return !excluded(String(path)); }) : removals || []
		};
	}

	function frontendDraftForFile(request, file) {
		if (!file) {
			return null;
		}
		return sourceView(request).draft(file);
	}

	function sourceForFile(file) {
		return sourceView(currentActiveRequest()).read(file);
	}

	function frontendDraftEntriesUnder(request, baseDir) {
		return sourceView(request).entriesUnder(baseDir);
	}

	function frontendWriteFile(file, content) {
		var parent = file.getParentFile();
		if (parent) {
			parent.mkdirs();
		}
		FileUtils.writeStringToFile(file, String(content || ""), "UTF-8");
	}

	function frontendCopyFlowSvelteOverlay(sourceDir, overlayDir, request) {
		var sources = sourceView(request);
		if (sourceDir) {
			sources.files(sourceDir).forEach(function (file) {
				if (sources.isDirectory(file)) {
					frontendCopyFlowSvelteOverlay(file, new File(overlayDir, file.getName()), request);
				} else if (sources.isFile(file)) {
					var draft = frontendDraftForFile(request, file);
					var target = new File(overlayDir, file.getName());
					if (draft === null) {
						var parent = target.getParentFile();
						if (parent) {
							parent.mkdirs();
						}
						FileUtils.copyFile(file, target);
					} else {
						frontendWriteFile(target, draft);
					}
				}
			});
		}
	}

	function frontendWriteExtraDraftEntries(entries, baseDir, overlayDir) {
		entries.forEach(function (entry) {
			var target = new File(overlayDir, String(entry.relativePath));
			if (!target.isFile()) {
				frontendWriteFile(target, entry.content);
			}
		});
	}

	function frontendFlowSvelteSourceRoot(modelPath) {
		var filePath = String(modelPath.getCanonicalPath());
		var marker = File.separator + "src" + File.separator + "routes" + File.separator;
		var index = filePath.indexOf(marker);
		if (index >= 0) {
			return new File(filePath.substring(0, index)).getCanonicalFile();
		}
		return modelPath.getParentFile().getCanonicalFile();
	}

	function frontendRelativePath(baseDir, file) {
		var basePath = canonicalPath(baseDir);
		var filePath = canonicalPath(file);
		if (filePath === basePath) {
			return "";
		}
		if (filePath.indexOf(basePath + File.separator) === 0) {
			return filePath.substring(basePath.length + 1);
		}
		return file.getName();
	}

	function frontendEffectiveModelPath(request, info, modelPath) {
		var draft = frontendDraftForFile(request, modelPath);
		var isFlowSvelte = String(modelPath.getName()).endsWith(".flow.svelte");
		var sourceBaseDir = isFlowSvelte ? frontendFlowSvelteSourceRoot(modelPath) : null;
		var draftEntries = isFlowSvelte ? frontendDraftEntriesUnder(request, sourceBaseDir) : [];
		if (draft === null) {
			if (!isFlowSvelte || !sourceView(request).hasChangesUnder(sourceBaseDir)) {
				return {
					file: modelPath,
					cleanup: null,
					effectiveSourceRoot: null,
					sourceIdentityRoot: null
				};
			}
		}
		var settings = info.settings || {};
		var projectRoot = fileForProjectPath(new File("."), request.projectDir || "");
		var sourceRoot = String(settings.privateDir || "_private/svelte").replace(/^\/+/, "");
		frontendPrivateRootFile(projectRoot, settings, frontendProjectName(request));
		var draftDir = new File(projectRoot || new File("."), sourceRoot + "/.flow-drafts");
		draftDir.mkdirs();
		if (isFlowSvelte) {
			var overlayDir = new File(draftDir, sha256Hex(String(modelPath.getCanonicalPath())).substring(0, 16));
			if (overlayDir.exists()) {
				FileUtils.deleteDirectory(overlayDir);
			}
			overlayDir.mkdirs();
			frontendCopyFlowSvelteOverlay(sourceBaseDir, overlayDir, request);
			frontendWriteExtraDraftEntries(draftEntries, sourceBaseDir, overlayDir);
			return {
				file: new File(overlayDir, frontendRelativePath(sourceBaseDir, modelPath)).getCanonicalFile(),
				cleanup: overlayDir,
				// canonical as the model file: with a local working directory, _private is a link, and the frontbuilder
				// maps back to the project sources only the paths found below this root
				effectiveSourceRoot: overlayDir.getCanonicalFile(),
				sourceIdentityRoot: sourceBaseDir
			};
		}
		var draftFile = new File(draftDir, sha256Hex(String(modelPath.getCanonicalPath())).substring(0, 16) + ".front.json");
		frontendWriteFile(draftFile, draft);
		return {
			file: draftFile.getCanonicalFile(),
			cleanup: draftFile,
			effectiveSourceRoot: null,
			sourceIdentityRoot: null
		};
	}

	function frontendGenerateArgs(resourceRoot, projectRoot, projectName, modelPath, generationMode) {
		var generateArgs = [
			"--flow-source-root", sourcePaths().root,
			"--source-codec-file", String(engineModuleFile("source-attribute-name-codec.js").getAbsolutePath()),
			"--project-root", String(projectRoot.getAbsolutePath()),
			"--project-name", String(projectName || ""),
			"--model", String(modelPath.getAbsolutePath()),
			"--mode", generationMode
		];
		frontendReferenceCliArgs(projectRoot, resourceRoot).forEach(function (arg) {
			generateArgs.push(arg);
		});
		return generateArgs;
	}

	// The generation runs in the frontbuilder companion (warm compiler and loaders)
	// instead of a Node process per step. A provider that predates the `generate`
	// operation keeps the one-shot process; a generation error is a failed step.
	function frontendCompanionGenerateStep(npm, resourceRoot, projectRoot, projectName, modelPath, generationMode, envValues, startedAt) {
		var args = frontendGenerateArgs(resourceRoot, projectRoot, projectName, modelPath, generationMode);
		frontendStudioLog("[Svelte frontbuilder] > companion generate " + args.join(" "));
		try {
			var result = frontendRunDocumentServer(resourceRoot, args, "generate", {
				env: envValues || {},
				timeoutMs: FRONTEND_COMPANION_GENERATE_TIMEOUT_MS
			});
			return {
				action: "generate",
				command: "companion generate " + args.join(" "),
				cwd: String(resourceRoot.getAbsolutePath()),
				exitCode: 0,
				stdout: String(result.output || ""),
				stderr: "",
				ok: true,
				skipped: false,
				companion: true,
				durationMs: frontendDurationMs(startedAt)
			};
		} catch (companionError) {
			var message = String(companionError && companionError.message || companionError);
			if (companionError && companionError.frontendDocumentResponse === true
					&& !/Unknown (option|document server operation)/.test(message)) {
				frontendStudioLog("[Svelte frontbuilder] companion generate failed: " + message, true);
				return {
					action: "generate",
					command: "companion generate " + args.join(" "),
					cwd: String(resourceRoot.getAbsolutePath()),
					exitCode: 1,
					stdout: message,
					stderr: "",
					ok: false,
					skipped: false,
					companion: true,
					durationMs: frontendDurationMs(startedAt)
				};
			}
			runtimeState.frontendDocumentServerStats.fallbacks++;
			frontendStudioLog("[Svelte frontbuilder] companion generate unavailable, using a Node process: " + message, true);
			return null;
		}
	}

	// An install with --prefer-offline takes the package documents of the npm cache without revalidating them: a cache
	// older than a pinned version fails (ETARGET, or ERESOLVE for a peer it cannot find). A failed install is retried
	// once with --prefer-online, which revalidates them and still takes the packages the cache has; null for another
	// command.
	function frontendOnlineRetryArgs(args) {
		var index = args.indexOf("--prefer-offline");
		if (index < 0) {
			return null;
		}
		var retry = args.slice(0);
		retry[index] = "--prefer-online";
		return retry;
	}

	function frontendRunCommandFor(action, npm, resourceRoot, projectRoot, projectName, modelPath, generatedRoot, generationMode) {
		if (action === "installBuilder") {
			// --no-save: npm installs from the lockfile of the builder without writing it again (an npm of another version
			// rewrote it, and the clone of the library in the Studio showed it modified)
			return [npm, "--prefix", String(resourceRoot.getAbsolutePath()), "install", "--prefer-offline", "--no-audit", "--no-fund", "--no-save"];
		}
		if (action === "generate") {
			return frontendTsxCommand(resourceRoot, "src-builder/cli.ts",
				frontendGenerateArgs(resourceRoot, projectRoot, projectName, modelPath, generationMode));
		}
		if (action === "installApp") {
			return [npm, "--prefix", String(generatedRoot.getAbsolutePath()), "install", "--prefer-offline", "--no-audit", "--no-fund"];
		}
		if (action === "check") {
			return [npm, "--prefix", String(generatedRoot.getAbsolutePath()), "run", "check"];
		}
		if (action === "build") {
			return [npm, "--prefix", String(generatedRoot.getAbsolutePath()), "run", "build"];
		}
		var error = new Error("Unsupported frontbuilder action: " + action + ". Use install, generate, check or build.");
		error.code = "FRONTBUILDER_UNSUPPORTED_ACTION";
		throw error;
	}

	function frontendDependencyFingerprint(root, npm) {
		var entries = ["npm\n" + String(npm || "")];
		["package.json", "package-lock.json"].forEach(function (name) {
			var file = new File(root, name);
			if (file.isFile()) {
				entries.push(name + "\n" + sha256Hex(String(FileUtils.readFileToString(file, "UTF-8"))));
			}
		});
		return entries.length > 1 ? sha256Hex(entries.join("\n")) : "";
	}

	function frontendDependencyManifestFingerprint(root, npm) {
		var file = new File(root, "package.json");
		if (!file.isFile()) {
			return "";
		}
		try {
			var manifest = JSON.parse(String(FileUtils.readFileToString(file, "UTF-8")));
			function stable(value) {
				if (Array.isArray(value)) {
					return "[" + value.map(stable).join(",") + "]";
				}
				if (value && typeof value === "object") {
					return "{" + Object.keys(value).sort().map(function (key) {
						return JSON.stringify(key) + ":" + stable(value[key]);
					}).join(",") + "}";
				}
				return JSON.stringify(value);
			}
			var runtimeManifest = {
				type: manifest.type || "",
				packageManager: manifest.packageManager || "",
				dependencies: manifest.dependencies || {},
				devDependencies: manifest.devDependencies || {},
				optionalDependencies: manifest.optionalDependencies || {},
				peerDependencies: manifest.peerDependencies || {},
				overrides: manifest.overrides || {},
				resolutions: manifest.resolutions || {},
				devScript: manifest.scripts && manifest.scripts.dev || ""
			};
			return sha256Hex("npm\n" + String(npm || "") + "\n" + stable(runtimeManifest));
		} catch (ignored) {
			return "";
		}
	}

	function frontendDevRestartRequired(dependenciesInstalled, previousFingerprint, currentFingerprint) {
		return dependenciesInstalled === true
			&& (!previousFingerprint || !currentFingerprint || previousFingerprint !== currentFingerprint);
	}

	function frontendDependencyInstallStamp(root, kind) {
		if (kind === "builder") {
			return new File(new File(root, "node_modules"), ".flow-svelte-builder-install.json");
		}
		return new File(root, ".flow-svelte-install.json");
	}

	function frontendDependencyInstallReusable(root, fingerprint, kind) {
		if (!fingerprint || !new File(root, "node_modules").isDirectory()) {
			return false;
		}
		var stamp = frontendDependencyInstallStamp(root, kind);
		if (!stamp.isFile()) {
			return false;
		}
		try {
			var value = JSON.parse(String(FileUtils.readFileToString(stamp, "UTF-8")));
			return value && value.version === 1 && value.fingerprint === fingerprint;
		} catch (ignored) {
			return false;
		}
	}

	// Generated applications with the same dependencies get the same packages: the packages npm installs for the first
	// one are kept in a store, and the next ones receive a copy instead of installing them again (30 to 50 s without
	// npm cache): a clone of the whole folder on macOS (APFS, under a second), else a copy by cp, which clones the files
	// where the storage allows it.
	// - The key of an entry covers what npm installs from: package.json, the lockfile, .npmrc, the content of the local
	//   tarballs, Node.js, npm and the platform. Dependencies npm resolves elsewhere (git, folders, links, aliases, URLs)
	//   and installation scripts of the application are never shared: npm installs them.
	// - Only an application without node_modules receives a copy, and only a first installation is kept: npm updates
	//   an existing node_modules itself.
	// - An entry appears complete (renamed into place at once) and is never written again; an application receives its
	//   copy under a temporary name, renamed node_modules at once: concurrent builds never see a partial folder.
	// - The store keeps the entries used last; the others leave once unused for an hour.
	// - Only on local storage: a network or virtual file system (a Docker Desktop bind mount) copies more slowly than
	//   npm installs. Servers keep applications on local storage with a local working directory.
	var FRONTEND_SHARED_APP_MODULES = "svelte-app-modules";
	var FRONTEND_SHARED_APP_MODULES_KEPT = 3;
	var FRONTEND_SHARED_APP_MODULES_IDLE_MS = 3600000;
	// a copy file by file on a network or virtual file system (a Docker Desktop bind mount, NFS, SMB) takes longer than
	// npm, which writes in parallel: 222 s against 95 s with npm cache on a Docker Desktop bind mount
	var FRONTEND_SHARED_APP_MODULES_REMOTE = /^(virtiofs|9p|nfs\d*|cifs|smb\w*|afpfs|webdav|davfs|fuse(\..*)?|ceph|glusterfs|lustre|gpfs)$/i;
	// written in node_modules by the tools of an application (SvelteKit, Vite), not by npm
	var FRONTEND_SHARED_APP_MODULES_GENERATED = ["$app", ".vite", ".vite-temp", ".cache"];
	var FRONTEND_APP_INSTALL_SCRIPTS = ["preinstall", "install", "postinstall", "prepublish", "preprepare", "prepare", "postprepare"];

	// @return the store: in the local working directory of the engine, else in the private folder of the builder
	//         project (out of its sources and archives); null when there is none
	function frontendSharedAppModulesStore(resourceRoot) {
		try {
			var local = localWorkDirectory();
			if (local && local.isEnabled()) {
				return local.getDirectory(FRONTEND_SHARED_APP_MODULES);
			}
			var builderProject = resourceRoot ? projectRootAbove(resourceRoot.getCanonicalFile()) : null;
			return builderProject ? new File(builderProject, "_private/" + FRONTEND_SHARED_APP_MODULES) : null;
		} catch (e) {
			return null;
		}
	}

	// the versions of the tools, by path, size and date of their file (threads of the shared runtime)
	var frontendToolVersions = new ConcurrentHashMap();

	// @return the path of a tool of Node.js and its version, which a copy of the folder of the tool keeps (unlike
	//         dates): node --version for node, the version of its package for npm; "" when unknown
	function frontendToolIdentity(file, node) {
		try {
			var real = file.getCanonicalFile();
			var path = String(real.getPath());
			var cacheKey = path + "\n" + real.length() + "\n" + real.lastModified();
			var known = frontendToolVersions.get(cacheKey);
			if (known == null) {
				var version = "";
				if (node) {
					var pb = new Packages.java.lang.ProcessBuilder(javaStringList([path, "--version"]));
					pb.redirectErrorStream(true);
					var process = pb.start();
					if (process.waitFor(10, Packages.java.util.concurrent.TimeUnit.SECONDS)) {
						var output = String(Packages.org.apache.commons.io.IOUtils.toString(process.getInputStream(), "UTF-8")).trim();
						version = process.exitValue() === 0 ? output : "";
					} else {
						process.destroyForcibly();
					}
				} else {
					// npm-cli.js in the npm package
					for (var folder = real.getParentFile(), depth = 0; folder && depth < 3; folder = folder.getParentFile(), depth++) {
						var manifest = new File(folder, "package.json");
						if (manifest.isFile()) {
							var value = JSON.parse(String(FileUtils.readFileToString(manifest, "UTF-8")));
							version = value.name === "npm" ? String(value.version || "") : "";
							break;
						}
					}
				}
				frontendToolVersions.put(cacheKey, version);
				known = version;
			}
			known = String(known);
			return known ? path + "\n" + known : "";
		} catch (e) {
			return "";
		}
	}

	// @return the key of the packages npm installs in root, "" when they are not shared
	function frontendSharedAppModulesKey(root, npm) {
		try {
			var manifestFile = new File(root, "package.json");
			if (!manifestFile.isFile()) {
				return "";
			}
			var manifest = JSON.parse(String(FileUtils.readFileToString(manifestFile, "UTF-8")));
			var scripts = manifest.scripts || {};
			if (manifest.workspaces || manifest.bundleDependencies || manifest.bundledDependencies
					|| FRONTEND_APP_INSTALL_SCRIPTS.some(function (name) {
						return Object.prototype.hasOwnProperty.call(scripts, name);
					})) {
				return "";
			}
			if (String(JavaSystem.getProperty("os.name") || "").toLowerCase().indexOf("windows") >= 0) {
				// no copy that keeps the links of node_modules
				return "";
			}
			var npmFile = new File(String(npm || ""));
			var npmIdentity = frontendToolIdentity(npmFile, false);
			// npm runs the node next to it (frontendExecutablePathPrefix)
			var nodeIdentity = frontendToolIdentity(new File(npmFile.getParentFile(), "node"), true);
			if (!npmIdentity || !nodeIdentity) {
				return "";
			}
			var entries = [
				"version\n1",
				"platform\n" + JavaSystem.getProperty("os.name") + "\n" + JavaSystem.getProperty("os.arch"),
				"npm\n" + npmIdentity,
				"node\n" + nodeIdentity,
				"package.json\n" + sha256FileHex(manifestFile)
			];
			var shareable = true;
			var check = function (name, spec) {
				spec = String(spec);
				if (spec.indexOf("file:") === 0) {
					var path = spec.substring(5);
					var tarball = (new File(path).isAbsolute() ? new File(path) : new File(root, path)).toPath().normalize().toFile();
					if (tarball.isFile()) {
						entries.push("file\n" + name + "\n" + sha256FileHex(tarball));
					} else {
						// a folder, linked by npm
						shareable = false;
					}
				} else if (/[:\/\\#]/.test(spec)) {
					// git, link:, npm: alias, URL, GitHub shorthand
					shareable = false;
				}
			};
			["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"].forEach(function (section) {
				var dependencies = manifest[section] || {};
				Object.keys(dependencies).sort().forEach(function (name) {
					check(name, dependencies[name]);
				});
			});
			(function overrides(value, name) {
				if (value && typeof value === "object") {
					Object.keys(value).sort().forEach(function (key) {
						overrides(value[key], key);
					});
				} else if (typeof value === "string") {
					check(name, value);
				}
			})(manifest.overrides || {}, "");
			if (!shareable) {
				return "";
			}
			["package-lock.json", "npm-shrinkwrap.json", ".npmrc"].forEach(function (name) {
				var file = new File(root, name);
				if (file.isFile()) {
					entries.push(name + "\n" + sha256FileHex(file));
				}
			});
			return sha256Hex(entries.join("\n"));
		} catch (e) {
			return "";
		}
	}

	// What the packages of an application depend on beyond its exact key: base, the toolchain and settings two
	// installations must share to start one from the other, and its declared dependencies. @return null when unknown
	function frontendSharedAppModulesProfile(root, npm) {
		try {
			var manifest = JSON.parse(String(FileUtils.readFileToString(new File(root, "package.json"), "UTF-8")));
			var npmFile = new File(String(npm || ""));
			var npmIdentity = frontendToolIdentity(npmFile, false);
			var nodeIdentity = frontendToolIdentity(new File(npmFile.getParentFile(), "node"), true);
			if (!npmIdentity || !nodeIdentity) {
				return null;
			}
			var npmrc = new File(root, ".npmrc");
			var entries = [
				"version\n1",
				"platform\n" + JavaSystem.getProperty("os.name") + "\n" + JavaSystem.getProperty("os.arch"),
				"npm\n" + npmIdentity,
				"node\n" + nodeIdentity,
				".npmrc\n" + (npmrc.isFile() ? sha256FileHex(npmrc) : ""),
				"overrides\n" + JSON.stringify(manifest.overrides || {})
			];
			var dependencies = {};
			["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"].forEach(function (section) {
				var declared = manifest[section] || {};
				Object.keys(declared).sort().forEach(function (name) {
					var spec = String(declared[name]);
					dependencies[section + "/" + name] = spec;
					if (spec.indexOf("file:") === 0) {
						// a local tarball rewritten under the same name: npm may keep the copied package, so its
						// content belongs to base, and an entry installed from another content is never a start
						var path = spec.substring(5);
						var tarball = (new File(path).isAbsolute() ? new File(path) : new File(root, path)).toPath().normalize().toFile();
						entries.push("file\n" + name + "\n" + (tarball.isFile() ? sha256FileHex(tarball) : ""));
					}
				});
			});
			return { base: sha256Hex(entries.join("\n")), dependencies: dependencies };
		} catch (e) {
			return null;
		}
	}

	// @return whether a folder, or else its nearest existing parent, is on local storage
	function frontendLocalStorage(file) {
		try {
			var path = file.getAbsoluteFile().toPath();
			while (path != null && !java.nio.file.Files.exists(path)) {
				path = path.getParent();
			}
			return path != null
				&& !FRONTEND_SHARED_APP_MODULES_REMOTE.test(String(java.nio.file.Files.getFileStore(path.toRealPath()).type()));
		} catch (e) {
			return false;
		}
	}

	// @return {store, key, profile} for an application without node_modules whose packages are shared, else null
	function frontendSharedAppModules(resourceRoot, generatedRoot, npm) {
		if (!generatedRoot || java.nio.file.Files.exists(new File(generatedRoot, "node_modules").toPath(),
				java.nio.file.LinkOption.NOFOLLOW_LINKS)) {
			return null;
		}
		var store = frontendSharedAppModulesStore(resourceRoot);
		if (!store || !frontendLocalStorage(store) || !frontendLocalStorage(generatedRoot)) {
			return null;
		}
		var key = frontendSharedAppModulesKey(generatedRoot, npm);
		return key ? { store: store, key: key, profile: frontendSharedAppModulesProfile(generatedRoot, npm) } : null;
	}

	var frontendCloneFileHandle = null;

	// clonefile(2) of macOS through the foreign function interface (Java 22 and later), null without them
	function frontendCloneFileCall() {
		if (frontendCloneFileHandle === null) {
			frontendCloneFileHandle = false;
			try {
				var ValueLayout = engineClass("java.lang.foreign.ValueLayout");
				var linker = engineClass("java.lang.foreign.Linker").nativeLinker();
				var symbol = linker.defaultLookup().find("clonefile");
				if (symbol.isPresent()) {
					frontendCloneFileHandle = linker.downcallHandle(symbol.get(), engineClass("java.lang.foreign.FunctionDescriptor")
						.of(ValueLayout.JAVA_INT, ValueLayout.ADDRESS, ValueLayout.ADDRESS, ValueLayout.JAVA_INT));
				}
			} catch (e) {
				// copied by cp
			}
		}
		return frontendCloneFileHandle || null;
	}

	// Copies the folder source to target, which does not exist yet: one clone of the whole folder on macOS, else cp,
	// cloning the files where the storage allows it. Links stay links.
	// @return whether target is a complete copy; a failed copy may leave a partial target, for the caller to remove
	function frontendCopyFolder(source, target) {
		var os = String(JavaSystem.getProperty("os.name") || "").toLowerCase();
		if (os.indexOf("windows") >= 0) {
			return false;
		}
		var mac = os.indexOf("mac") >= 0;
		var cloneFile = mac ? frontendCloneFileCall() : null;
		if (cloneFile) {
			var arena = engineClass("java.lang.foreign.Arena").ofConfined();
			try {
				var args = engineClass("java.lang.reflect.Array").newInstance(JavaObject, 3);
				args[0] = arena.allocateFrom(String(source.getAbsolutePath()));
				args[1] = arena.allocateFrom(String(target.getAbsolutePath()));
				args[2] = engineClass("java.lang.Integer").valueOf(0);
				if (Number(cloneFile.invokeWithArguments(args)) === 0) {
					return true;
				}
			} catch (e) {
				// copied by cp
			} finally {
				arena.close();
			}
			FileUtils.deleteQuietly(target);
		}
		var command = mac
			? ["/bin/cp", "-c", "-R", "-p", String(source.getAbsolutePath()), String(target.getAbsolutePath())]
			: ["cp", "-a", "--reflink=auto", String(source.getAbsolutePath()), String(target.getAbsolutePath())];
		return frontendRunProcess(command, source.getParentFile(), {}).exitCode === 0;
	}

	// Gives root, an application without node_modules, the packages of the entry key and the lockfile npm wrote for
	// them. @return whether node_modules is in place
	function frontendRestoreSharedAppModules(root, store, key) {
		var Files = java.nio.file.Files;
		var entry = new File(store, key);
		var description = new File(entry, "entry.json");
		if (!description.isFile() || !new File(entry, "node_modules").isDirectory()) {
			return false;
		}
		// in use: kept by the cleanup of the store
		description.setLastModified(JavaSystem.currentTimeMillis());
		var nodeModules = new File(root, "node_modules");
		var copy = new File(root, ".node_modules.shared-" + Packages.java.util.UUID.randomUUID());
		try {
			// copies left by an interrupted restore of this application (its installations run one at a time)
			(root.listFiles() || []).forEach(function (file) {
				if (String(file.getName()).indexOf(".node_modules.shared-") === 0) {
					FileUtils.deleteQuietly(file);
				}
			});
			if (!frontendCopyFolder(new File(entry, "node_modules"), copy)) {
				return false;
			}
			Files.move(copy.toPath(), nodeModules.toPath(), java.nio.file.StandardCopyOption.ATOMIC_MOVE);
			var lock = new File(entry, "package-lock.json");
			if (lock.isFile()) {
				var lockCopy = new File(root, ".package-lock.json.shared-" + Packages.java.util.UUID.randomUUID());
				FileUtils.copyFile(lock, lockCopy);
				Files.move(lockCopy.toPath(), new File(root, "package-lock.json").toPath(),
					java.nio.file.StandardCopyOption.REPLACE_EXISTING, java.nio.file.StandardCopyOption.ATOMIC_MOVE);
			}
			return true;
		} catch (e) {
			frontendStudioLog("[Svelte frontbuilder] Unable to copy the shared app dependencies, npm installs them: " + String(e), true);
			return false;
		} finally {
			if (Files.exists(copy.toPath(), java.nio.file.LinkOption.NOFOLLOW_LINKS)) {
				FileUtils.deleteQuietly(copy);
			}
		}
	}

	// Starts root, an application without node_modules nor lockfile, from the entry of the store whose dependencies are
	// nearest to its own, with the same toolchain and settings (profile.base): npm then installs only the difference.
	// Entries kept without a profile are left out. @return the key of that entry, or ""
	function frontendSeedSharedAppModules(root, store, profile) {
		if (!profile || !store || new File(root, "package-lock.json").exists() || new File(root, "npm-shrinkwrap.json").exists()) {
			return "";
		}
		var wanted = profile.dependencies || {};
		var names = Object.keys(wanted);
		var best = null;
		(store.listFiles() || []).forEach(function (folder) {
			var name = String(folder.getName());
			var description = new File(folder, "entry.json");
			if (name.charAt(0) === "." || !description.isFile() || !new File(folder, "node_modules").isDirectory()) {
				return;
			}
			var entry = null;
			try {
				entry = JSON.parse(String(FileUtils.readFileToString(description, "UTF-8")));
			} catch (e) {
				return;
			}
			if (!entry || entry.base !== profile.base || !entry.dependencies || typeof entry.dependencies !== "object") {
				return;
			}
			var shared = names.filter(function (dependency) {
				return entry.dependencies[dependency] === wanted[dependency];
			}).length;
			var differences = names.length + Object.keys(entry.dependencies).length - 2 * shared;
			var used = description.lastModified();
			if (shared > 0 && (!best || differences < best.differences || (differences === best.differences && used > best.used))) {
				best = { key: name, differences: differences, used: used };
			}
		});
		return best && frontendRestoreSharedAppModules(root, store, best.key) ? best.key : "";
	}

	// Keeps the packages npm has just installed in root, which had none, as the entry key, unless the store has it;
	// with the profile of the application, a next one with close dependencies can start from them
	function frontendKeepSharedAppModules(root, store, key, profile) {
		var Files = java.nio.file.Files;
		var entry = new File(store, key);
		if (new File(entry, "entry.json").isFile()) {
			return;
		}
		var local = localWorkDirectory();
		var temporary = new File(store, ".tmp-" + Packages.java.util.UUID.randomUUID());
		try {
			temporary.mkdirs();
			if (local) {
				// removed at the next engine start when interrupted
				local.beginWork(temporary);
			}
			var modules = new File(temporary, "node_modules");
			if (!frontendCopyFolder(new File(root, "node_modules"), modules)) {
				return;
			}
			FRONTEND_SHARED_APP_MODULES_GENERATED.forEach(function (name) {
				FileUtils.deleteQuietly(new File(modules, name));
			});
			var lock = new File(root, "package-lock.json");
			if (lock.isFile()) {
				FileUtils.copyFile(lock, new File(temporary, "package-lock.json"));
			}
			var description = {
				version: 1,
				key: key,
				createdAt: new Date().toISOString()
			};
			if (profile && profile.base && profile.dependencies) {
				description.base = profile.base;
				description.dependencies = profile.dependencies;
			}
			FileUtils.writeStringToFile(new File(temporary, "entry.json"), JSON.stringify(description), "UTF-8");
			// fails when another build kept it first: an entry is never replaced
			Files.move(temporary.toPath(), entry.toPath(), java.nio.file.StandardCopyOption.ATOMIC_MOVE);
			frontendStudioLog("[Svelte frontbuilder] App dependencies kept for the next applications with the same dependencies.");
		} catch (e) {
			if (!new File(entry, "entry.json").isFile()) {
				frontendStudioLog("[Svelte frontbuilder] Unable to keep the app dependencies: " + String(e), true);
			}
		} finally {
			if (Files.exists(temporary.toPath(), java.nio.file.LinkOption.NOFOLLOW_LINKS)) {
				FileUtils.deleteQuietly(temporary);
			}
			if (local) {
				local.endWork(temporary);
			}
		}
		frontendCleanSharedAppModules(store);
	}

	// The entries used last stay, the others leave once unused for an hour, as do the leftovers of interrupted work
	function frontendCleanSharedAppModules(store) {
		var now = JavaSystem.currentTimeMillis();
		var entries = [];
		var leftovers = [];
		(store.listFiles() || []).forEach(function (file) {
			var name = String(file.getName());
			if (name.indexOf(".tmp-") === 0 || name.indexOf(".trash-") === 0) {
				if (now - file.lastModified() > FRONTEND_SHARED_APP_MODULES_IDLE_MS) {
					leftovers.push(file);
				}
			} else if (file.isDirectory()) {
				entries.push({ file: file, used: new File(file, "entry.json").lastModified() });
			}
		});
		entries.sort(function (a, b) {
			return b.used - a.used;
		});
		entries.slice(FRONTEND_SHARED_APP_MODULES_KEPT).forEach(function (entry) {
			if (now - entry.used > FRONTEND_SHARED_APP_MODULES_IDLE_MS) {
				try {
					// out of reach at once, then deleted
					var trash = new File(store, ".trash-" + Packages.java.util.UUID.randomUUID());
					java.nio.file.Files.move(entry.file.toPath(), trash.toPath(), java.nio.file.StandardCopyOption.ATOMIC_MOVE);
					leftovers.push(trash);
				} catch (e) {
					// left for a next cleanup
				}
			}
		});
		leftovers.forEach(function (file) {
			FileUtils.deleteQuietly(file);
		});
	}

	var relocatedBuilderModules = {};
	var BUILDER_INSTALL_SCRIPTS = ["preinstall", "install", "postinstall", "prepare"];

	// With a local working directory (engine 8.5 and later), the packages of a builder that accepts it are installed
	// there, instead of in its folder of the library project, in the workspace that may be shared and slow:
	// node_modules becomes a link to its place there. Otherwise (no local working directory, symbolic links not
	// available as on Windows without the privilege, or an older builder), the packages are installed in the builder
	// folder, and a link left there by a previous configuration goes.
	// @param refresh to check the place again, before installing: it may have been removed since
	// @return the folder where npm installs the packages of the builder, or null to install them in resourceRoot
	function frontendBuilderInstallPrefix(resourceRoot, refresh) {
		var local = localWorkDirectory();
		if (!local || !resourceRoot) {
			return null;
		}
		try {
			var root = resourceRoot.getCanonicalFile();
			var key = String(root.getPath());
			if (!refresh && Object.prototype.hasOwnProperty.call(relocatedBuilderModules, key)) {
				return relocatedBuilderModules[key];
			}
			var prefix = null;
			var projectRoot = projectRootAbove(root);
			if (projectRoot) {
				var relative = String(projectRoot.toPath().relativize(root.toPath())).replace(/\\/g, "/");
				var projectName = projectNameForRoot(projectRoot);
				var modules = relative ? relative + "/node_modules" : "node_modules";
				if (local.isEnabled() && frontendBuilderAcceptsLinkedModules(root)) {
					var nodeModules = local.relocate(projectName, projectRoot, modules);
					if (java.nio.file.Files.isSymbolicLink(nodeModules.toPath())) {
						prefix = relative ? new File(local.getProjectDirectory(projectName), relative) : local.getProjectDirectory(projectName);
					}
				} else {
					// only a link to <local working directory>/projects/<project>/<folder>: one made by hand stays
					var link = new File(projectRoot, modules).toPath();
					var tail = "/projects/" + projectName + "/" + modules;
					if (java.nio.file.Files.isSymbolicLink(link)
						&& String(java.nio.file.Files.readSymbolicLink(link)).replace(/\\/g, "/").slice(-tail.length) === tail) {
						java.nio.file.Files.delete(link);
					}
				}
			}
			relocatedBuilderModules[key] = prefix;
			return prefix;
		} catch (e) {
			return null;
		}
	}

	// Whether the builder works with its node_modules being a link, as its package declares
	function frontendBuilderAcceptsLinkedModules(resourceRoot) {
		try {
			var manifest = JSON.parse(String(FileUtils.readFileToString(new File(resourceRoot, "package.json"), "UTF-8")));
			return !!(manifest.convertigoFlow && manifest.convertigoFlow.linkedNodeModules === true);
		} catch (e) {
			return false;
		}
	}

	// The package files of the builder, copied where npm installs its packages, as npm replaces a node_modules link it
	// installs into. The installation scripts of the builder package are left out, as they work on its sources, and
	// its local packages (file:) come along.
	// @return the installation scripts left out, to run in the builder folder once the packages are installed
	function frontendCopyBuilderPackageFiles(resourceRoot, prefix) {
		prefix.mkdirs();
		var manifest = JSON.parse(String(FileUtils.readFileToString(new File(resourceRoot, "package.json"), "UTF-8")));
		var scripts = manifest.scripts || {};
		var leftOut = BUILDER_INSTALL_SCRIPTS.filter(function (name) {
			return Object.prototype.hasOwnProperty.call(scripts, name);
		});
		leftOut.forEach(function (name) {
			delete scripts[name];
		});
		var root = String(resourceRoot.getCanonicalPath());
		["dependencies", "devDependencies", "optionalDependencies"].forEach(function (section) {
			var dependencies = manifest[section] || {};
			Object.keys(dependencies).forEach(function (name) {
				var spec = String(dependencies[name]);
				if (spec.indexOf("file:") !== 0 || new File(spec.substring(5)).isAbsolute()) {
					return;
				}
				var source = new File(resourceRoot, spec.substring(5)).getCanonicalFile();
				var path = String(source.getPath());
				if (path.indexOf(root + File.separator) === 0) {
					var copy = new File(prefix, path.substring(root.length + 1));
					// replaced, as the copy methods Rhino selects do not overwrite
					FileUtils.deleteQuietly(copy);
					if (source.isDirectory()) {
						FileUtils.copyDirectory(source, copy);
					} else if (source.isFile()) {
						FileUtils.copyFile(source, copy);
					}
				} else {
					dependencies[name] = "file:" + path;
				}
			});
		});
		FileUtils.writeStringToFile(new File(prefix, "package.json"), JSON.stringify(manifest, null, 2) + "\n", "UTF-8");
		["package-lock.json", "npm-shrinkwrap.json", ".npmrc"].forEach(function (name) {
			var file = new File(resourceRoot, name);
			var copy = new File(prefix, name);
			FileUtils.deleteQuietly(copy);
			if (file.isFile()) {
				FileUtils.copyFile(file, copy);
			}
		});
		return leftOut;
	}

	// The packages of the builder installed where prefix is, then its installation scripts run in its folder (they
	// build provider-dist from its sources)
	function frontendBuilderLocalInstallCommands(npm, resourceRoot, prefix, scripts) {
		var commands = [{ args: frontendRunCommandFor("installBuilder", npm, prefix), cwd: prefix }];
		(scripts || []).forEach(function (script) {
			commands.push({ args: [npm, "--prefix", String(resourceRoot.getAbsolutePath()), "run", script], cwd: resourceRoot });
		});
		return commands;
	}

	function frontendRunBuilderInstallLocally(npm, resourceRoot, prefix, envValues, startedAt) {
		var local = localWorkDirectory();
		var nodeModules = new File(prefix, "node_modules");
		var commands = frontendBuilderLocalInstallCommands(npm, resourceRoot, prefix, frontendCopyBuilderPackageFiles(resourceRoot, prefix));
		// an installation interrupted there is removed at the next engine start, instead of being reused half done
		local.beginWork(nodeModules);
		var outputs = [];
		var ran = [];
		var exitCode = 0;
		for (var i = 0; i < commands.length && exitCode === 0; i++) {
			var result = frontendRunProcess(commands[i].args, commands[i].cwd, envValues);
			outputs.push(result.output);
			ran.push(commands[i].args.join(" "));
			exitCode = result.exitCode;
		}
		if (exitCode === 0) {
			writeFrontendDependencyInstallStamp(resourceRoot, frontendDependencyFingerprint(resourceRoot, npm), "builder");
			runtimeState.frontendDependencyFingerprints = {};
			local.endWork(nodeModules);
		}
		return {
			action: "installBuilder",
			command: ran.join(" && "),
			cwd: String(prefix.getAbsolutePath()),
			exitCode: exitCode,
			stdout: outputs.join("\n"),
			stderr: "",
			ok: exitCode === 0,
			skipped: false,
			durationMs: frontendDurationMs(startedAt)
		};
	}

	// In the Studio, the dependencies of the Svelte builder are installed in the background as soon as a runtime is
	// created (the first Flow call of the Studio, the start of a conversation of the Assistant included): the first
	// frontend (its document server, its dev mode) does not wait for them. Each runtime created checks them again (a new
	// version of the builder, dependencies removed), never twice at the same time.
	// @return whether a preparation was started
	function frontendBuilderWarmup() {
		try {
			if (!Packages.com.twinsoft.convertigo.engine.Engine.isStudioMode()) {
				return false;
			}
			var resourceRoot = frontendSvelteToolRoot(null, "src-builder/frontDocumentCli.ts");
			if (!resourceRoot || !new File(resourceRoot, "package.json").isFile()) {
				return false;
			}
			// one preparation at a time per engine and builder folder, whichever runtime is created first; nothing else
			// runs in this thread (resolving npm may install the managed Node.js): ensureFrontendDocumentDependencies
			// returns at once when the installed dependencies match their fingerprint
			var properties = Packages.java.lang.System.getProperties();
			var running = "convertigo.flow.frontendBuilderWarmup.running." + String(resourceRoot.getAbsolutePath());
			if (properties.putIfAbsent(running, "running") != null) {
				return false;
			}
			var thread = new Packages.java.lang.Thread(new JavaAdapter(Packages.java.lang.Runnable, {
				run: function () {
					try {
						ensureFrontendDocumentDependencies(resourceRoot);
						frontendStudioLog("[Svelte frontbuilder] Builder dependencies prepared in the background.");
					} catch (e) {
						frontendStudioLog("[Svelte frontbuilder] Background builder preparation failed: "
							+ String(e && e.message || e), true);
					} finally {
						properties.remove(running);
					}
				}
			}), "Flow Svelte builder warm-up");
			thread.setDaemon(true);
			thread.setPriority(Packages.java.lang.Thread.MIN_PRIORITY);
			thread.start();
			return true;
		} catch (e) {
			return false;
		}
	}

	function ensureFrontendDocumentDependencies(resourceRoot) {
		var npm = frontendExecutable("npm", "authoring");
		// packages installed in the builder folder before a local working directory was set are installed again there
		frontendBuilderInstallPrefix(resourceRoot);
		var fingerprint = frontendDependencyFingerprint(resourceRoot, npm);
		if (frontendDependencyInstallReusable(resourceRoot, fingerprint, "builder")) {
			return;
		}
		var dependencyLock = frontendBuilderDependencyLock();
		dependencyLock.lock();
		try {
			fingerprint = frontendDependencyFingerprint(resourceRoot, npm);
			if (frontendDependencyInstallReusable(resourceRoot, fingerprint, "builder")) {
				return;
			}
			var result = frontendRunStep(
				"installBuilder",
				npm,
				resourceRoot,
				resourceRoot,
				"",
				resourceRoot,
				resourceRoot,
				"authoring",
				{
					PATH: frontendExecutablePathPrefix(npm) + String(Packages.java.lang.System.getenv("PATH") || "")
				}
			);
			if (!result.ok) {
				var error = new Error("Unable to install Svelte authoring dependencies.\n" + String(result.stdout || ""));
				error.code = "FRONTEND_BUILDER_INSTALL_FAILED";
				error.hint = "Check npm access and workspace permissions, then retry the authoring operation.";
				throw error;
			}
		} finally {
			dependencyLock.unlock();
		}
	}

	function writeFrontendDependencyInstallStamp(root, fingerprint, kind) {
		if (!fingerprint) {
			return;
		}
		var stamp = frontendDependencyInstallStamp(root, kind);
		stamp.getParentFile().mkdirs();
		FileUtils.writeStringToFile(stamp, JSON.stringify({
			version: 1,
			fingerprint: fingerprint
		}), "UTF-8");
	}

	function frontendDurationMs(startedAt) {
		return Math.max(0, Math.round(Number(JavaSystem.nanoTime() - startedAt) / 1000000));
	}

	function frontendPerformanceMark(phase) {
		try {
			Packages.com.twinsoft.convertigo.engine.flow.FlowStudioSupport.performanceProfileMark(String(phase || ""));
		} catch (ignored) {
		}
	}

	function frontendPerformanceDuration(phase, nanos) {
		try {
			Packages.com.twinsoft.convertigo.engine.flow.FlowStudioSupport.performanceProfileAdd(
				String(phase || ""), Math.max(0, Math.round(Number(nanos) || 0)));
		} catch (ignored) {
		}
	}

	// a failed install with --prefer-offline is run once more with --prefer-online (frontendOnlineRetryArgs)
	function frontendRunProcess(args, cwd, envValues) {
		var run = frontendRunProcessOnce(args, cwd, envValues);
		var retryArgs = run.exitCode > 0 ? frontendOnlineRetryArgs(args) : null;
		if (!retryArgs) {
			return run;
		}
		frontendStudioLog("[Svelte frontbuilder] The install failed with --prefer-offline: retrying once with --prefer-online.");
		var retried = frontendRunProcessOnce(retryArgs, cwd, envValues);
		return { output: run.output + "\n" + retried.output, exitCode: retried.exitCode };
	}

	function frontendRunProcessOnce(args, cwd, envValues) {
		var pb = new Packages.java.lang.ProcessBuilder(javaStringList(args));
		pb.directory(cwd);
		pb.redirectErrorStream(true);
		var env = pb.environment();
		env.remove("npm_config_prefix");
		env.remove("NPM_CONFIG_PREFIX");
		Object.keys(envValues || {}).forEach(function (key) {
			env.put(String(key), String(envValues[key]));
		});
		frontendStudioLog("[Svelte frontbuilder] > " + args.join(" "));
		var cancel = frontendCancellableBuild.get();
		if (cancel && cancel.get("cancelled").get()) {
			return { output: "Cancelled: the development mode of the project started.", exitCode: -1 };
		}
		var process = pb.start();
		if (cancel) {
			cancel.get("processes").add(process);
			if (cancel.get("cancelled").get()) {
				frontendDestroyProcessTree(process);
			}
		}
		try {
			var output = frontendReadProcessOutput(process.getInputStream(), "Svelte frontbuilder");
			var exitCode = process.waitFor();
			frontendStudioLog("[Svelte frontbuilder] exit " + exitCode + ": " + args[0]);
			return { output: output, exitCode: exitCode };
		} catch (error) {
			// Destroying a cancelled process can close its output stream before the reader reaches EOF.
			if (cancel && cancel.get("cancelled").get()) {
				return { output: "Cancelled: the development mode of the project started.", exitCode: -1 };
			}
			throw error;
		} finally {
			if (cancel) {
				cancel.get("processes").remove(process);
			}
		}
	}

	// A production build in the background gives way to a new start of the development mode of its project: the
	// start waited for the whole vite build on the lock of the project (a minute on a small server), while the output
	// is built again anyway when the development server stops. The build writes to a staging folder published at its
	// end, so the previous production output stays, and the production state stays dirty. Shared by the runtimes,
	// with Java objects only.
	var frontendCancellableBuild = new Packages.java.lang.ThreadLocal();

	var localProductionBuildCancels = new Packages.java.util.concurrent.ConcurrentHashMap();

	function frontendProductionBuildCancels() {
		return sharedServerJavaMap("flow.frontbuilder.productionBuildCancels", localProductionBuildCancels);
	}

	function frontendDestroyProcessTree(process) {
		try {
			var descendants = process.descendants().iterator();
			while (descendants.hasNext()) {
				descendants.next().destroyForcibly();
			}
		} catch (ignored) {
		}
		process.destroyForcibly();
	}

	// @return whether a production build of the project was running and is cancelled
	function frontendCancelProductionBuild(key) {
		var cancel = frontendProductionBuildCancels().get(String(key));
		if (!cancel || cancel.get("cancelled").getAndSet(true)) {
			return false;
		}
		var processes = cancel.get("processes").iterator();
		while (processes.hasNext()) {
			frontendDestroyProcessTree(processes.next());
		}
		frontendStudioLog("[Svelte production] Background build cancelled: the development mode of the project starts.");
		return true;
	}

	// The production build works in its own SvelteKit folder (FLOW_SVELTE_BUILD_OUT_DIR), while the generated
	// tsconfig.json extends the one of the default folder, which only the development server or a check writes: an
	// application never run in development mode gets it from svelte-kit sync before its build.
	// @return the sync that ran, null when nothing was needed or possible
	function frontendSyncSvelteKitDefaults(generatedRoot, envValues) {
		if (!generatedRoot || new File(generatedRoot, ".svelte-kit/tsconfig.json").isFile()) {
			return null;
		}
		// SvelteKit 3: the tsconfig.json extends $app/tsconfig, which needs no sync before the build
		try {
			var tsconfig = new File(generatedRoot, "tsconfig.json");
			if (tsconfig.isFile() && /"extends"\s*:\s*"\$app\/tsconfig/.test(String(FileUtils.readFileToString(tsconfig, "UTF-8")))) {
				return null;
			}
		} catch (unreadable) {}
		var kit = new File(generatedRoot, "node_modules/@sveltejs/kit");
		var bin;
		try {
			var manifest = JSON.parse(String(FileUtils.readFileToString(new File(kit, "package.json"), "UTF-8")));
			bin = typeof manifest.bin === "string" ? manifest.bin : manifest.bin && manifest.bin["svelte-kit"];
		} catch (e) {
			return null;
		}
		var cli = bin ? new File(kit, String(bin)) : null;
		if (!cli || !cli.isFile()) {
			return null;
		}
		var env = {};
		Object.keys(envValues || {}).forEach(function (key) {
			if (key !== "FLOW_SVELTE_BUILD_OUT_DIR") {
				env[key] = envValues[key];
			}
		});
		var args = [frontendExecutable("node"), String(cli.getAbsolutePath()), "sync"];
		var run = frontendRunProcess(args, generatedRoot, env);
		return { command: args.join(" "), output: run.output, exitCode: run.exitCode };
	}

	// npm install removes node_modules/$app, which is no package: SvelteKit 3 writes there the tsconfig.json that the one of
	// the application extends, and Vite reads it to transform each module. A Vite left running after an installation (a
	// dev.sync that refreshed the dependencies without restarting it) then fails every module on [TSCONFIG_ERROR] Failed
	// to load tsconfig '$app/tsconfig', while the pages are still served 200 (the browser shows the error overlay). The
	// same sync as before its start writes it back; Vite keeps the failure until the tsconfig.json of the application
	// changes, which the same content written again tells it. Nothing runs while the file is in place.
	// @return null when nothing was needed, else the preparation ({ok, message}) with its durationMs
	function frontendRestoreDevTsconfig(generatedRoot) {
		if (!generatedRoot || !new File(generatedRoot, "node_modules").isDirectory()
				|| new File(generatedRoot, "node_modules/$app/tsconfig.json").isFile()) {
			return null;
		}
		var startedAt = JavaSystem.nanoTime();
		var prepared = frontendPrepareDevTsconfig(generatedRoot);
		var tsconfig = new File(generatedRoot, "tsconfig.json");
		try {
			if (prepared.ok && tsconfig.isFile()) {
				FileUtils.writeStringToFile(tsconfig, FileUtils.readFileToString(tsconfig, "UTF-8"), "UTF-8");
			}
		} catch (unwritable) {
			// the smoke check tells whether Vite transforms again
		}
		prepared.durationMs = frontendDurationMs(startedAt);
		frontendStudioLog("[Svelte dev] node_modules/$app/tsconfig.json was missing (npm install removes it): "
			+ (prepared.ok ? "written back by svelte-kit sync" : prepared.message) + " in " + prepared.durationMs + " ms.", !prepared.ok);
		return prepared;
	}

	function frontendPrepareDevTsconfig(generatedRoot) {
		var target = new File(generatedRoot, "node_modules/$app/tsconfig.json");
		var kit = new File(generatedRoot, "node_modules/@sveltejs/kit");
		var bin;
		try {
			var manifest = JSON.parse(String(FileUtils.readFileToString(new File(kit, "package.json"), "UTF-8")));
			bin = typeof manifest.bin === "string" ? manifest.bin : manifest.bin && manifest.bin["svelte-kit"];
		} catch (error) {}
		var cli = bin ? new File(kit, String(bin)) : null;
		if (!cli || !cli.isFile()) {
			return {ok: false, message: "Cannot prepare node_modules/$app/tsconfig.json: the installed svelte-kit command is missing."};
		}
		var run = frontendRunProcess([frontendExecutable("node"), String(cli.getAbsolutePath()), "sync"], generatedRoot, {});
		if (run.exitCode !== 0) {
			return {ok: false, message: "svelte-kit sync failed before starting Vite: " + String(run.output || "exit " + run.exitCode)};
		}
		if (!target.isFile()) {
			return {ok: false, message: "svelte-kit sync completed, but node_modules/$app/tsconfig.json is missing."};
		}
		return {ok: true};
	}

	function frontendRunStep(stepAction, npm, resourceRoot, projectRoot, projectName, modelPath, generatedRoot, generationMode, envValues) {
		if (stepAction !== "installBuilder") {
			return frontendRunStepLocked(stepAction, npm, resourceRoot, projectRoot, projectName, modelPath, generatedRoot, generationMode, envValues);
		}
		var dependencyLock = frontendBuilderDependencyLock();
		dependencyLock.lock();
		try {
			return frontendRunStepLocked(stepAction, npm, resourceRoot, projectRoot, projectName, modelPath, generatedRoot, generationMode, envValues);
		} finally {
			dependencyLock.unlock();
		}
	}

	function frontendRunStepLocked(stepAction, npm, resourceRoot, projectRoot, projectName, modelPath, generatedRoot, generationMode, envValues) {
		var startedAt = JavaSystem.nanoTime();
		if (stepAction === "installBuilder") {
			// packages installed in the builder folder before a local working directory was set are installed again there
			frontendBuilderInstallPrefix(resourceRoot);
		}
		var installRoot = stepAction === "installBuilder"
			? resourceRoot
			: stepAction === "installApp" ? generatedRoot : null;
		var installKind = stepAction === "installBuilder" ? "builder" : "app";
		var dependencyFingerprint = installRoot ? frontendDependencyFingerprint(installRoot, npm) : "";
		if (installRoot && frontendDependencyInstallReusable(installRoot, dependencyFingerprint, installKind)) {
			frontendStudioLog("[Svelte frontbuilder] Reusing installed " + installKind + " dependencies.");
			return {
				action: stepAction,
				command: "",
				cwd: String(installRoot.getAbsolutePath()),
				exitCode: 0,
				stdout: "",
				stderr: "",
				ok: true,
				skipped: true,
				durationMs: frontendDurationMs(startedAt)
			};
		}
		var appModules = stepAction === "installApp" ? frontendSharedAppModules(resourceRoot, generatedRoot, npm) : null;
		if (appModules && frontendRestoreSharedAppModules(generatedRoot, appModules.store, appModules.key)) {
			writeFrontendDependencyInstallStamp(generatedRoot, frontendDependencyFingerprint(generatedRoot, npm), "app");
			frontendStudioLog("[Svelte frontbuilder] App dependencies copied from an application with the same dependencies.");
			return {
				action: stepAction,
				command: "",
				cwd: String(generatedRoot.getAbsolutePath()),
				exitCode: 0,
				stdout: "",
				stderr: "",
				ok: true,
				skipped: false,
				shared: true,
				durationMs: frontendDurationMs(startedAt)
			};
		}
		if (appModules && frontendSeedSharedAppModules(generatedRoot, appModules.store, appModules.profile)) {
			frontendStudioLog("[Svelte frontbuilder] App dependencies started from an application with close dependencies; npm installs the difference.");
		}
		if (stepAction === "generate") {
			var companionStep = frontendCompanionGenerateStep(npm, resourceRoot, projectRoot, projectName,
				modelPath, generationMode, envValues, startedAt);
			if (companionStep) {
				return companionStep;
			}
		}
		var builderPrefix = stepAction === "installBuilder" ? frontendBuilderInstallPrefix(resourceRoot, true) : null;
		if (builderPrefix) {
			return frontendRunBuilderInstallLocally(npm, resourceRoot, builderPrefix, envValues, startedAt);
		}
		var synced = stepAction === "build" ? frontendSyncSvelteKitDefaults(generatedRoot, envValues) : null;
		if (synced && synced.exitCode !== 0) {
			return {
				action: stepAction,
				command: synced.command,
				cwd: String(generatedRoot.getAbsolutePath()),
				exitCode: synced.exitCode,
				stdout: synced.output,
				stderr: "",
				ok: false,
				skipped: false,
				durationMs: frontendDurationMs(startedAt)
			};
		}
		var cwd = stepAction === "installApp" || stepAction === "check" || stepAction === "build"
			? generatedRoot
			: resourceRoot;
		var args = frontendRunCommandFor(stepAction, npm, resourceRoot, projectRoot, projectName, modelPath, generatedRoot, generationMode);
		var run = frontendRunProcess(args, cwd, envValues);
		var output = synced ? synced.output + "\n" + run.output : run.output;
		var exitCode = run.exitCode;
		if (installRoot && exitCode === 0) {
			writeFrontendDependencyInstallStamp(
				installRoot,
				frontendDependencyFingerprint(installRoot, npm),
				installKind
			);
			if (stepAction === "installBuilder") {
				runtimeState.frontendDependencyFingerprints = {};
			}
			if (appModules) {
				frontendKeepSharedAppModules(generatedRoot, appModules.store, appModules.key, appModules.profile);
			}
		}
		return {
			action: stepAction,
			command: (synced ? synced.command + " && " : "") + args.join(" "),
			cwd: String(cwd.getAbsolutePath()),
			exitCode: exitCode,
			stdout: output,
			stderr: "",
			ok: exitCode === 0,
			skipped: false,
			durationMs: frontendDurationMs(startedAt)
		};
	}

	function frontendAcceptanceProbe() {
		return [
			"async () => {",
			"  const startedAt = Date.now();",
			"  const deadline = startedAt + 15000;",
			"  const sleep = (delay) => new Promise((resolve) => setTimeout(resolve, delay));",
			"  const visible = (element) => {",
			"    const rect = element.getBoundingClientRect();",
			"    const style = getComputedStyle(element);",
			"    return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';",
			"  };",
			"  const pending = () => {",
			"    const text = document.body.innerText;",
			"    return /initializ|synchron|\\bsync(?:ing)?\\b|optimis|loading|chargement/i.test(text) || /\\b(?:active|change|changed|pending)\\s+\\d+\\/\\d+\\b/i.test(text);",
			"  };",
			"  let previousState = '';",
			"  let stableSince = startedAt;",
			"  let pendingText = true;",
			"  while (Date.now() < deadline) {",
			"    const state = [",
			"      document.readyState,",
			"      location.href,",
			"      document.querySelectorAll('*').length,",
			"      document.querySelectorAll('button').length,",
			"      document.images.length,",
			"      [...document.images].filter((image) => image.complete).length,",
			"      document.documentElement.scrollWidth,",
			"      document.documentElement.scrollHeight",
			"    ].join('|');",
			"    if (state !== previousState) {",
			"      previousState = state;",
			"      stableSince = Date.now();",
			"    }",
			"    pendingText = pending();",
			"    if (!pendingText && Date.now() - startedAt >= 750 && Date.now() - stableSince >= 500) break;",
			"    await sleep(200);",
			"  }",
			"  const buttons = [...document.querySelectorAll('button')].filter(visible);",
			"  const images = [...document.querySelectorAll('img')].filter(visible);",
			"  const waitedMs = Date.now() - startedAt;",
			"  return {",
			"    url: location.href,",
			"    title: document.title,",
			"    viewport: [innerWidth, innerHeight],",
			"    waitedMs,",
			"    timedOut: Date.now() >= deadline,",
			"    terminalReached: !pendingText,",
			"    visibleButtons: buttons.length,",
			"    buttonLabels: buttons.slice(0, 30).map((button) => (button.textContent || '').trim()),",
			"    visibleImages: images.length,",
			"    brokenImages: images.filter((image) => image.naturalWidth === 0).slice(0, 20).map((image) => ({ alt: image.alt, src: image.currentSrc || image.src })),",
			"    horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,",
			"    pendingText,",
			"    bodyText: document.body.innerText.slice(0, 500)",
			"  };",
			"}"
		].join("\n");
	}

	// The Studio runs the build in a browser of its own (openBuilt), not in the dev viewer Playwright drives, and its
	// viewer is one page an agent must never navigate, open, close or resize: there, the plan checks the build over HTTP
	// from the viewer (the page and the scripts and styles it loads) and leaves the proof of the behaviour to the dev
	// viewer. Elsewhere, the plan opens the build in the browser of the agent.
	function frontendStudioViewer() {
		try {
			return Packages.com.twinsoft.convertigo.engine.Engine.isStudioMode() === true;
		} catch (standalone) {
			return false;
		}
	}

	function frontendBuildHttpProbe(url) {
		return [
			"async () => {",
			"  const url = new URL(" + JSON.stringify(String(url || "")) + ", location.href).href;",
			"  const out = { url, page: 0, assets: [], failed: [] };",
			"  try {",
			"    const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });",
			"    out.page = response.status;",
			"    const html = await response.text();",
			"    const doc = new DOMParser().parseFromString(html, 'text/html');",
			"    const refs = [...doc.querySelectorAll('script[src], link[rel=stylesheet][href], link[rel=modulepreload][href]')]",
			"      .map((node) => new URL(node.getAttribute('src') || node.getAttribute('href'), url).href).slice(0, 40);",
			"    for (const ref of refs) {",
			"      try {",
			"        const asset = await fetch(ref, { credentials: 'same-origin', cache: 'no-store' });",
			"        out.assets.push({ url: ref, status: asset.status });",
			"        if (!asset.ok) out.failed.push(ref);",
			"      } catch (error) { out.failed.push(ref + ' ' + (error && error.message || error)); }",
			"    }",
			"  } catch (error) { out.error = String(error && error.message || error); }",
			"  out.ok = out.page === 200 && out.assets.length > 0 && !out.failed.length && !out.error;",
			"  return out;",
			"}"
		].join("\n");
	}

	// One path of flow-acceptance.json in its own format only: a known kind, the known fields, texts of 200 characters
	// and lists of 20 texts at most, once a boolean; anything else is left out (a file edited by hand or left by a
	// failed generation passes nothing else to the agent).
	function frontendAcceptancePath(entry) {
		if (!entry || typeof entry !== "object" || ["write", "carry", "load"].indexOf(entry.kind) < 0) {
			return null;
		}
		var path = { kind: entry.kind };
		// in the order the provider writes them
		["page", "trigger", "to", "carries", "calls", "once", "prove"].forEach(function (key) {
			var value = entry[key];
			if (key === "once") {
				if (value === true || value === false) path.once = value;
			} else if (key === "carries" || key === "calls") {
				if (Object.prototype.toString.call(value) === "[object Array]") {
					path[key] = value.filter(function (item) { return typeof item === "string"; }).slice(0, 20)
						.map(function (item) { return item.substring(0, 200); });
				}
			} else if (typeof value === "string") {
				path[key] = value.substring(0, 200);
			}
		});
		return path;
	}

	// The paths a person walks to prove the application (flow-acceptance.json, which the Svelte provider writes beside
	// the generated sources: writes, carried values, loads), 60 at most, each in its own format; the server never runs them.
	function frontendAcceptancePaths(request) {
		try {
			var root = request ? frontendGeneratedRootFile(request, frontbuilderSettingsForRequest(request)) : null;
			var file = root ? new File(root, "flow-acceptance.json") : null;
			if (!file || !file.isFile() || file.length() > 262144) {
				return null;
			}
			var manifest = JSON.parse(String(FileUtils.readFileToString(file, "UTF-8")));
			var paths = manifest && Object.prototype.toString.call(manifest.paths) === "[object Array]"
				? manifest.paths.slice(0, 60).map(frontendAcceptancePath).filter(Boolean) : [];
			return paths.length ? paths : null;
		} catch (_unreadable) {
			return null;
		}
	}

	// The probes prove that the build renders; the walk of the paths and of each criterion proves that it works
	// (flow://guide/frontend-svelte/proof, Application Acceptance).
	function frontendAcceptanceWalk(paths) {
		return "Fill the seen column of your acceptance table (criterion, path, seen), written from the specification before building: " +
			(paths ? "walk each of paths, and each acceptance criterion of the specification that goes through a screen, "
			: "walk each acceptance criterion of the specification that goes through a screen, ") +
			"as its user would, with a verifier or a sub-agent of your host: fill, submit and read the result on the screen, " +
			"one refused value per form whose message must show, leave each list and come back. A direct Flow call proves no " +
			"screen (flow://guide/frontend-svelte/proof, Application Acceptance).";
	}

	function frontendAcceptancePlan(url, request) {
		var probe = frontendAcceptanceProbe();
		var paths = frontendAcceptancePaths(request);
		var plan = frontendAcceptanceProbes(url, probe);
		if (paths) {
			plan.paths = paths;
		}
		plan.next = plan.next + " " + frontendAcceptanceWalk(paths);
		return plan;
	}

	function frontendAcceptanceProbes(url, probe) {
		if (frontendStudioViewer()) {
			return {
				strategy: "studio-viewer-plan",
				path: url ? String(new Packages.java.net.URI(url).getPath()) : "",
				calls: [
					{ tool: "browser_evaluate", arguments: { function: frontendBuildHttpProbe(url) } }
				],
				checks: ["the built page answers 200", "every script and style it loads answers 200"],
				studioRule: "The Studio viewer is one page: never navigate, open, close or resize it. openBuilt shows the build to the user in a Studio browser that Playwright does not drive.",
				next: "Execute the call unchanged on the current viewer page: ok must be true; it proves that the build renders, not that it works. Prove the behaviour on the dev viewer, whose sources are the ones built."
			};
		}
		return {
			strategy: "safe-playwright-plan",
			path: url ? String(new Packages.java.net.URI(url).getPath()) : "",
			calls: [
				{ tool: "browser_navigate", arguments: { url: url } },
				{ tool: "browser_resize", arguments: { width: 1280, height: 720 } },
				{ tool: "browser_evaluate", arguments: { function: probe } },
				{ tool: "browser_resize", arguments: { width: 390, height: 844 } },
				{ tool: "browser_evaluate", arguments: { function: probe } },
				{ tool: "browser_console_messages", arguments: { level: "error", all: true } },
				{ tool: "browser_close", arguments: {} }
			],
			checks: ["expected visible content", "broken images", "pending startup state", "console and page errors", "desktop and mobile overflow"],
			selectorRule: "Flow ids are authoring identities, not guaranteed DOM ids. Prefer roles, visible text, images and rendered semantic selectors.",
			next: "Execute calls unchanged and in order: they prove that the build renders, not that it works."
		};
	}

	// The lines of a step output that name its failure: errors, npm and Vite failures, prerendering, exit codes. A
	// build prints its failure last (SvelteKit reports the prerendering after the compiled chunks), so the last
	// lines are kept when there are too many.
	function frontendStepErrorLines(text) {
		var max = 20;
		var pattern = /Error\b|\berror\b|\bERR!|prerender|\[vite\]|\bexit(?:ed)?\s+(?:with\s+)?(?:code|status)\b|\bELIFECYCLE\b|\bfailed\b/i;
		var lines = [];
		String(text || "").split(/\r?\n/).forEach(function (line) {
			line = line.trim();
			if (!line || !pattern.test(line) || lines[lines.length - 1] === line) {
				return;
			}
			lines.push(line.length > 300 ? line.substring(0, 299) + "…" : line);
		});
		return {
			lines: lines.length > max ? lines.slice(lines.length - max) : lines,
			omitted: Math.max(0, lines.length - max)
		};
	}

	// The output of a failed step in a response: its start and its end, where a build reports its failure, with the
	// number of characters cut and the private file that keeps the whole output.
	function frontendStepOutputExcerpt(text, logPath) {
		var head = 1000;
		var tail = 3000;
		text = String(text || "");
		if (text.length <= head + tail) {
			return { stdout: text, truncatedChars: 0 };
		}
		var cut = text.length - head - tail;
		return {
			stdout: text.substring(0, head) + "\n[… " + cut + " characters cut"
				+ (logPath ? ", full output in " + logPath : "") + " …]\n" + text.substring(text.length - tail),
			truncatedChars: cut
		};
	}

	// Writes the whole output of a failed step to a private file of the project and returns its project relative
	// path, or "" when it cannot be written: the Studio log of the frontbuilder is not kept in any server log.
	function frontendWriteStepOutputLog(projectRoot, step) {
		if (!projectRoot) {
			return "";
		}
		var path = "_private/logs/frontbuilder-" + String(step.action || "action").replace(/[^A-Za-z0-9_-]/g, "_") + ".log";
		try {
			FileUtils.writeStringToFile(new File(projectRoot, path), [
				"# " + new Date().toISOString() + " " + String(step.action || "") + " exit " + step.exitCode,
				step.command ? "# " + String(step.command) : "",
				step.cwd ? "# in " + String(step.cwd) : "",
				String(step.stdout || "")
			].filter(function (line) { return line !== ""; }).join("\n") + "\n", "UTF-8");
			return path;
		} catch (e) {
			return "";
		}
	}

	// The compact form of a failed step output: excerpt, error lines and private log of the whole output.
	function frontendFailedStepOutput(out, step, projectRoot) {
		var text = String(step.stdout || "");
		var errors = frontendStepErrorLines(text);
		var logPath = frontendWriteStepOutputLog(projectRoot, step);
		var excerpt = frontendStepOutputExcerpt(text, logPath);
		out.stdout = excerpt.stdout;
		if (excerpt.truncatedChars > 0) {
			out.truncatedChars = excerpt.truncatedChars;
		}
		if (errors.lines.length) {
			out.errorLines = errors.lines;
			if (errors.omitted > 0) {
				out.errorLinesOmitted = errors.omitted;
			}
		}
		if (logPath) {
			out.outputLog = logPath;
		}
		return out;
	}

	function frontendRunAction(request, blocks, action) {
		// the production build lock first: a background rebuild holds it before running its build
		var production = action === "build" ? frontendProductionBuildLock : null;
		if (production) {
			production.lock();
		}
		try {
			var lock = frontendProjectActionLock(request);
			lock.lock();
			try {
				return frontendRunActionLocked(request, blocks, action);
			} finally {
				lock.unlock();
			}
		} finally {
			if (production) {
				production.unlock();
			}
		}
	}

	function frontendRunActionLocked(request, blocks, action) {
		var actionStartedAt = JavaSystem.nanoTime();
		var info = frontbuilderSettingsForRequest(request);
		// An explicit production build runs while Svelte dev mode is active: it builds in its own SvelteKit folder and
		// publishes atomically, so the dev server keeps serving; only the automatic catch-up waits for dev to stop.
		var modelPath = frontendModelPath(request, info);
		if (!modelPath || !sourceView(request).isFile(modelPath)) {
			var projectLabel = String(request.project || (request.targetObject && request.targetObject.project) || "<project>");
			var bootstrapHint = "For a project without a Svelte frontend yet, call flow-project-bootstrap({project:" + JSON.stringify(projectLabel) +
				", ui:true}): it creates the frontend and its first page _flow/frontbuilder/svelte/model/" + projectLabel +
				"/src/routes/+page.flow.svelte, and keeps the backend and the existing engine.yaml values, so modelPath must name that page. Writing config.frontbuilder.svelte by hand creates no page.";
			if (!modelPath) {
				// No setting at all: a backend project whose frontend was never created gets the call that creates it (it111:
				// the hint told every agent never to bootstrap such a project again); a project with model sources lost its
				// setting, restored from the bootstrap value.
				var projectDirFile = request.projectDir ? fileForProjectPath(new File("."), request.projectDir) : null;
				var hasModel = projectDirFile !== null && new File(projectDirFile, "_flow/frontbuilder/svelte/model").isDirectory();
				return failure("frontbuilder", {
					code: "FRONTBUILDER_MODEL_REQUIRED",
					message: "No frontend model file is available: check engine.yaml property config.frontbuilder.svelte.modelPath.",
					details: {property: "config.frontbuilder.svelte.modelPath", modelPath: null},
					hint: hasModel
						? "Restore the bootstrap setting config.frontbuilder.svelte.modelPath: _flow/frontbuilder/svelte/model/<project>/src/routes/+page.flow.svelte and its model sources; do not bootstrap the existing project again."
						: bootstrapHint
				});
			}
			// A modelPath naming no file: the frontend of the project was never created (its config written by hand).
			// The path is answered as text relative to the project, never as the java.io.File.
			var projectRootPath = request.projectDir ? String(fileForProjectPath(new File("."), request.projectDir).getPath()) + File.separator : "";
			var missingModel = String(modelPath.getPath());
			if (projectRootPath && missingModel.indexOf(projectRootPath) === 0) {
				missingModel = missingModel.substring(projectRootPath.length).replace(/\\/g, "/");
			}
			return failure("frontbuilder", {
				code: "FRONTBUILDER_MODEL_REQUIRED",
				message: "The frontend model file " + missingModel + " named by engine.yaml property config.frontbuilder.svelte.modelPath does not exist.",
				details: {property: "config.frontbuilder.svelte.modelPath", modelPath: missingModel},
				hint: bootstrapHint
			});
		}
		var effective = frontendEffectiveModelPath(request, info, modelPath);
		var sourcePath = String((request.action && request.action.payload && request.action.payload.sourcePath) || request.sourcePath || request.sourceFile || "");
		var draftCount = frontendDraftCount(request);
		var settings = info.settings || {};
		var projectRoot = frontendProjectRootFile(request);
		var projectName = frontendProjectName(request);
		var resourceRoot = frontendSvelteResourceRoot(request);
		var generatedRoot = frontendGeneratedRootFile(request, info);
		if (!resourceRoot || !resourceRoot.isDirectory() || !new File(resourceRoot, "package.json").isFile()) {
			return failure("frontbuilder", {
				code: "FRONTBUILDER_RESOURCE_ROOT_NOT_FOUND",
				message: "The Svelte frontbuilder resources are unavailable.",
				hint: "Load the lib_flow_frontbuilder_svelte project or fix the private frontbuilder resourceRoot configuration.",
				resourceRoot: resourceRoot ? String(resourceRoot.getAbsolutePath()) : ""
			});
		}
		var generationMode = "incremental";
		var sourceRoot = String(settings.privateDir || "_private/svelte");
		var buildOutput = String(settings.buildOutput || "DisplayObjects/mobile");
		var atomicOutput = action === "build" ? frontendAtomicBuildOutput(projectRoot, generatedRoot, buildOutput) : null;
		var npm = frontendExecutable("npm");
		var envValues = {
			FRONTBUILDER_PROJECT_ROOT: projectRoot ? String(projectRoot.getAbsolutePath()) : String(request.projectDir || ""),
			FRONTBUILDER_PROJECT_NAME: projectName,
			PATH: frontendExecutablePathPrefix(npm) + String(Packages.java.lang.System.getenv("PATH") || "")
		};
		var outputEnv = frontendGenerationOutputEnv(projectRoot, projectName, generatedRoot, sourceRoot, buildOutput);
		Object.keys(outputEnv).forEach(function (name) { envValues[name] = outputEnv[name]; });
		if (atomicOutput) {
			envValues.FLOW_SVELTE_BUILD_OUTPUT = String(atomicOutput.staging.getAbsolutePath());
			envValues.FLOW_SVELTE_BUILD_OUT_DIR = String(atomicOutput.kit.getAbsolutePath());
		}
		var draftsTemp = null;
		envValues.FRONTBUILDER_SOURCE_REMOVALS = JSON.stringify(request.sourceRemovals || []);
		if (draftCount > 0) {
			draftsTemp = File.createTempFile("c8o-frontbuilder-drafts-", ".json");
			FileUtils.writeStringToFile(draftsTemp, JSON.stringify(frontendSourceDrafts(request)), "UTF-8");
			envValues.FRONTBUILDER_DRAFTS_FILE = String(draftsTemp.getAbsolutePath());
		}
		if (effective.effectiveSourceRoot && effective.sourceIdentityRoot) {
			envValues.FRONTBUILDER_EFFECTIVE_SOURCE_ROOT = String(effective.effectiveSourceRoot.getAbsolutePath());
			envValues.FRONTBUILDER_SOURCE_IDENTITY_ROOT = String(effective.sourceIdentityRoot.getAbsolutePath());
		}
		var actions = frontendActionSteps(action);
		if (actions.indexOf("generate") >= 0) {
			// the companion reuses the catalog and blocks a mutation loaded under the same key
			var catalogCacheKey = frontendCatalogCacheKey(request);
			if (catalogCacheKey) {
				envValues.FRONTBUILDER_CATALOG_CACHE_KEY = catalogCacheKey;
			}
		}
		var steps = [];
		var ok = true;
		var currentStepAction = "";
		var currentStepStartedAt = 0;
		try {
			for (var i = 0; i < actions.length; i++) {
				currentStepAction = actions[i];
				currentStepStartedAt = JavaSystem.nanoTime();
				var step = frontendRunStep(currentStepAction, npm, resourceRoot, projectRoot, projectName, effective.file, generatedRoot, generationMode, envValues);
				steps.push(step);
				if (step.ok === false) {
					ok = false;
					break;
				}
				var privateCalls = currentStepAction === "generate" && actions.indexOf("build") >= 0
					? frontendPrivateCallsStep(generatedRoot, request, info) : null;
				if (privateCalls) {
					steps.push(privateCalls);
					if (privateCalls.ok === false) {
						ok = false;
						break;
					}
				}
			}
			if (ok && atomicOutput) {
				currentStepAction = "publish";
				currentStepStartedAt = JavaSystem.nanoTime();
				frontendPromoteBuildOutput(atomicOutput);
				steps.push({
					action: "publish",
					ok: true,
					exitCode: 0,
					skipped: false,
					durationMs: frontendDurationMs(currentStepStartedAt)
				});
			}
		} catch (e) {
			ok = false;
			steps.push({
				action: currentStepAction || action,
				ok: false,
				exitCode: -1,
				stdout: String(e && (e.message || e) || ""),
				durationMs: frontendDurationMs(currentStepStartedAt || actionStartedAt)
			});
		} finally {
			try {
				if (atomicOutput && atomicOutput.staging.exists()) {
					FileUtils.deleteDirectory(atomicOutput.staging);
				}
				if (atomicOutput && atomicOutput.kit.exists()) {
					FileUtils.deleteDirectory(atomicOutput.kit);
				}
				if (draftsTemp) {
					draftsTemp["delete"]();
				}
				if (effective.cleanup) {
					if (effective.cleanup.isDirectory()) {
						FileUtils.deleteDirectory(effective.cleanup);
					} else {
						effective.cleanup["delete"]();
					}
				}
			} catch (e) {
			}
		}
		var compactSteps = steps.map(function (step) {
			var out = {
				action: step.action || "",
				ok: step.ok !== false,
				exitCode: step.exitCode,
				skipped: step.skipped === true,
				durationMs: Number(step.durationMs || 0)
			};
			if (step.shared === true) {
				out.shared = true;
			}
			if (step.ok === false && step.stdout) {
				frontendFailedStepOutput(out, step, projectRoot);
			}
			return out;
		});
		var response = {
			ok: ok,
			title: "Svelte frontbuilder",
			message: ok ? "Svelte frontbuilder action completed: " + action + "." : "Svelte frontbuilder action failed: " + action + ".",
			refresh: action === "generate" || action === "build",
			details: {
				action: action,
				projectRoot: projectRoot ? String(projectRoot.getAbsolutePath()) : String(request.projectDir || ""),
				projectName: projectName,
				resourceRoot: resourceRoot ? String(resourceRoot.getAbsolutePath()) : "",
				modelPath: modelPath ? String(modelPath.getAbsolutePath()) : "",
				effectiveModelPath: effective.file ? String(effective.file.getAbsolutePath()) : "",
				sourcePath: sourcePath,
				draftCount: draftCount,
				sourceRoot: sourceRoot,
				buildOutput: buildOutput,
				steps: compactSteps,
				durationMs: frontendDurationMs(actionStartedAt)
			}
		};
		// The warnings that a generation says without failing (a link to a Page not written yet, FLOW_PAGE_LINK_UNKNOWN):
		// the output of a step that succeeded is not kept, so its "Warning: CODE: message" lines are the warnings of the result.
		var generationWarnings = [];
		steps.forEach(function (step) {
			if (step && step.ok !== false && String(step.action || "") === "generate") {
				String(step.stdout || "").split("\n").forEach(function (line) {
					var found = /^Warning: ([A-Z][A-Z0-9_]{2,}): (.+)$/.exec(String(line).trim());
					if (found) {
						generationWarnings.push({ code: found[1], severity: "warning", message: found[2] });
					}
				});
			}
		});
		if (generationWarnings.length) {
			response.warnings = generationWarnings;
		}
		if (ok && action === "build") {
			var productionInfo = frontbuilderSettingsForRequest(request);
			var currentProductionFingerprint = frontendProductionFingerprint(request, productionInfo);
			var builtProductionFingerprint = String(request.productionBuildFingerprint
				|| currentProductionFingerprint);
			var productionState = frontendProductionLifecycle().completed(
				frontendReadProductionState(request, productionInfo),
				builtProductionFingerprint,
				new Date().toISOString(),
				frontendDurationMs(actionStartedAt)
			);
			productionState = frontendProductionLifecycle().observe(
				productionState,
				currentProductionFingerprint
			);
			frontendWriteProductionState(request, productionInfo, productionState);
			response.details.production = productionState;
			var builtUrl = frontendBuiltUrl(request);
			response.openUrl = builtUrl;
			response.acceptance = builtUrl ? frontendAcceptancePlan(builtUrl, request) : null;
		}
		if (ok && (action === "install" || action === "generate")) {
			response.details.production = frontendObserveProductionState(request, frontbuilderSettingsForRequest(request));
		}
		return response;
	}

	function frontendActionSteps(action) {
		if (action === "install") {
			return ["installBuilder", "generate", "installApp"];
		}
		if (action === "generate") {
			return ["installBuilder", "generate"];
		}
		if (action === "check" || action === "build") {
			return ["installBuilder", "generate", "installApp", action];
		}
		return [action];
	}

	function frontendActionStepPerformed(response, action) {
		var steps = response && response.details && response.details.steps || [];
		for (var i = 0; i < steps.length; i++) {
			if (String(steps[i].action || "") === String(action || "")
					&& steps[i].ok !== false && steps[i].skipped !== true) {
				return true;
			}
		}
		return false;
	}

	function frontendProjectName(request) {
		var target = request.targetObject || {};
		var root = request.root || {};
		return String(target.project || root.project
			|| projectNameForRoot(frontendProjectRootFile(request))
			|| currentProjectName(request) || "");
	}

	function frontendBuiltUrl(request) {
		var info = frontbuilderSettingsForRequest(request);
		var project = frontendProjectName(request);
		var buildOutput = String(info.settings.buildOutput || "DisplayObjects/mobile").replace(/^\/+/, "");
		if (!project) {
			return "";
		}
		var EnginePropertiesManager = Packages.com.twinsoft.convertigo.engine.EnginePropertiesManager;
		var PropertyName = Packages.com.twinsoft.convertigo.engine.EnginePropertiesManager.PropertyName;
		var baseUrl = typeof EnginePropertiesManager.getProperty === "function"
			? String(EnginePropertiesManager.getProperty(PropertyName.APPLICATION_SERVER_CONVERTIGO_URL) || "")
			: "";
		baseUrl = baseUrl.replace(/\/+$/, "");
		return baseUrl + "/projects/" + encodeURIComponent(project) + "/" + buildOutput + "/index.html";
	}

	function frontendDevProxyService() {
		return loadEngineModule("frontend-dev-proxy.js");
	}

	function frontendPublicBaseUrl(request) {
		var baseUrl = String(request && request.publicBaseUrl || "").trim();
		if (baseUrl) {
			return baseUrl;
		}
		try {
			var EnginePropertiesManager = Packages.com.twinsoft.convertigo.engine.EnginePropertiesManager;
			var PropertyName = Packages.com.twinsoft.convertigo.engine.EnginePropertiesManager.PropertyName;
			return String(EnginePropertiesManager.getProperty(PropertyName.APPLICATION_SERVER_CONVERTIGO_URL) || "");
		} catch (e) {
			return "";
		}
	}

	function frontendRegisterDevProxy(request, port, reusableTicket) {
		var manager = Packages.com.twinsoft.convertigo.engine.Engine.theApp.reverseProxyManager;
		var ticket = String(reusableTicket || "");
		if (!ticket || !manager.restoreLoopbackHttp(ticket, Number(port))) {
			ticket = String(manager.registerLoopbackHttp(Number(port)));
		}
		var plan = frontendDevProxyService().plan(frontendPublicBaseUrl(request), ticket, Number(port));
		if (!plan) {
			manager.removeReverseProxyHttp(ticket);
			return null;
		}
		return plan;
	}

	function frontendEnsureDevProxy(request, entry) {
		if (!entry || !entry.port || !entry.proxyKey) {
			return false;
		}
		try {
			var manager = Packages.com.twinsoft.convertigo.engine.Engine.theApp.reverseProxyManager;
			if (manager.getHttpHost(String(entry.proxyKey)) === null
					&& !manager.restoreLoopbackHttp(String(entry.proxyKey), Number(entry.port))) {
				return false;
			}
			var plan = frontendDevProxyService().plan(
				frontendPublicBaseUrl(request) || entry.publicBaseUrl, entry.proxyKey, Number(entry.port));
			if (!plan) {
				return false;
			}
			entry.url = plan.publicUrl;
			entry.localUrl = plan.localUrl;
			entry.publicBaseUrl = plan.publicBaseUrl;
			entry.proxyPath = plan.viteBase;
			entry.proxyActive = true;
			return true;
		} catch (e) {
			frontendStudioLog("[Svelte dev] Unable to restore the public dev route: " + String(e), true);
			return false;
		}
	}

	function frontendUnregisterDevProxy(entry) {
		if (!entry || !entry.proxyKey || entry.proxyActive === false) {
			return;
		}
		try {
			Packages.com.twinsoft.convertigo.engine.Engine.theApp.reverseProxyManager
				.removeReverseProxyHttp(String(entry.proxyKey));
		} catch (e) {
			frontendStudioLog("[Svelte dev] Unable to remove the public dev route: " + String(e), true);
		}
		entry.proxyActive = false;
	}

	function frontendDevKey(request, info) {
		return String(request.projectDir || "") + "|" + String(info.name || "svelte");
	}

	function frontendProjectRootFile(request) {
		return fileForProjectPath(new File("."), request.projectDir || "");
	}

	// An engine with a local working directory (Convertigo local_work.directory) keeps the generated application of a
	// project there: its private folder in the project becomes a link, and canonical paths reach its real place. Done
	// once per runtime and folder, before anything is written in it. Its build output is created first in the project,
	// which the local directory mirrors. An engine without it keeps the folder in the project.
	var relocatedFrontendRoots = {};

	// The local working directory of the engine (8.5 and later), null with an engine without it
	function localWorkDirectory() {
		try {
			var local = Packages.com.twinsoft.convertigo.engine.LocalWorkDirectory;
			return typeof local === "function" ? local : null;
		} catch (e) {
			return null;
		}
	}

	// The folder of the project holding a file, the nearest one with a c8oProject.yaml
	function projectRootAbove(file) {
		for (var current = file, depth = 0; current && depth < 8; current = current.getParentFile(), depth++) {
			if (new File(current, "c8oProject.yaml").isFile()) {
				return current;
			}
		}
		return null;
	}

	function frontendPrivateRootFile(projectRoot, settings, projectName) {
		var privateDir = String(settings && settings.privateDir || "_private/svelte");
		if (projectRoot && !new File(privateDir).isAbsolute()) {
			var key = String(projectRoot.getAbsolutePath()) + "|" + privateDir;
			if (!relocatedFrontendRoots[key]) {
				relocatedFrontendRoots[key] = true;
				try {
					var local = localWorkDirectory();
					if (local) {
						if (local.isEnabled()) {
							var output = fileForProjectPath(projectRoot, settings && settings.buildOutput || "DisplayObjects/mobile");
							if (output) {
								output.mkdirs();
							}
						}
						local.relocate(String(projectName || projectRoot.getName()), projectRoot, privateDir.replace(/^\/+/, ""));
					}
				} catch (e) {
					// the folder stays in the project
				}
			}
		}
		return fileForProjectPath(projectRoot || new File("."), privateDir);
	}

	function frontendGeneratedRootFile(request, info) {
		var settings = info && info.settings || {};
		return frontendPrivateRootFile(frontendProjectRootFile(request), settings, frontendProjectName(request));
	}

	function frontendGenerationOutputEnv(projectRoot, projectName, generatedRoot, sourceRoot, buildOutput) {
		var configured = new File(sourceRoot);
		var relative = !configured.isAbsolute();
		if (!configured.isAbsolute()) {
			configured = new File(projectRoot || new File("."), sourceRoot);
		}
		var values = {
			FRONTBUILDER_SOURCE_ROOT: sourceRoot,
			FRONTBUILDER_BUILD_OUTPUT: buildOutput,
			FRONTBUILDER_REAL_SOURCE_ROOT: ""
		};
		if (!configured.toPath().toAbsolutePath().normalize().equals(generatedRoot.toPath().toAbsolutePath().normalize())) {
			var local = localWorkDirectory();
			var workProject = relative && local && local.isEnabled() ? local.getProjectDirectory(projectName) : null;
			var approved = workProject ? new File(workProject, sourceRoot).getCanonicalFile() : null;
			if (!approved || !approved.equals(generatedRoot)) {
				throw new Error("FLOW_OUTPUT_PATH: output is not approved by the host");
			}
			values.FRONTBUILDER_REAL_SOURCE_ROOT = String(generatedRoot.getAbsolutePath());
		}
		return values;
	}

	function frontendProductionLifecycle() {
		return loadEngineModule("frontend-production-lifecycle.js");
	}

	function frontendProductionStateFile(request, info) {
		var generatedRoot = frontendGeneratedRootFile(request, info);
		return generatedRoot ? new File(generatedRoot, ".flow-svelte-production.json") : null;
	}

	function frontendReadProductionState(request, info) {
		var file = frontendProductionStateFile(request, info);
		try {
			if (file && file.isFile()) {
				return frontendProductionLifecycle().normalize(JSON.parse(String(FileUtils.readFileToString(file, "UTF-8"))));
			}
		} catch (ignored) {
		}
		return frontendProductionLifecycle().normalize(null);
	}

	function frontendWriteProductionState(request, info, state) {
		var file = frontendProductionStateFile(request, info);
		if (!file) {
			return;
		}
		file.getParentFile().mkdirs();
		var temporary = File.createTempFile("flow-svelte-production-", ".json", file.getParentFile());
		try {
			FileUtils.writeStringToFile(temporary, JSON.stringify(state, null, 2) + "\n", "UTF-8");
			replaceFile(temporary, file);
		} finally {
			temporary["delete"]();
		}
	}

	function frontendProductionFingerprint(request, info) {
		var model = frontendModelPath(request, info);
		if (!model || !model.isFile()) {
			return "";
		}
		var projectRoot = frontendProjectRootFile(request);
		var resourceRoot = frontendSvelteResourceRoot(request);
		var sourceRoot = model.getParentFile();
		while (sourceRoot && String(sourceRoot.getName()) !== "src") {
			sourceRoot = sourceRoot.getParentFile();
		}
		return sha256Hex([
			"flow-svelte-production-v1",
			fileFingerprint(model),
			sourceRoot && sourceRoot.isDirectory() ? directoryFingerprint(sourceRoot) : "",
			frontendDocumentDependenciesFingerprint(model, resourceRoot, projectRoot)
		].join("\n"));
	}

	function frontendObserveProductionState(request, info) {
		var state = frontendProductionLifecycle().observe(
			frontendReadProductionState(request, info),
			frontendProductionFingerprint(request, info)
		);
		frontendWriteProductionState(request, info, state);
		return state;
	}

	function frontendAtomicBuildOutput(projectRoot, generatedRoot, buildOutput) {
		var target = fileForProjectPath(projectRoot, buildOutput);
		var parent = target.getParentFile();
		parent.mkdirs();
		var suffix = String(new Date().getTime()) + "-" + Math.floor(Math.random() * 1000000);
		return {
			target: target,
			staging: new File(parent, "." + target.getName() + ".flow-build-" + suffix),
			backup: new File(parent, "." + target.getName() + ".flow-previous-" + suffix),
			kit: new File(generatedRoot, ".svelte-kit.flow-build-" + suffix)
		};
	}

	function frontendPromoteBuildOutput(output) {
		if (!output || !output.staging.isDirectory()) {
			throw new Error("The staged Svelte production output is missing.");
		}
		var envFile = new File(output.staging, "env.json");
		var env = JSON.parse(String(FileUtils.readFileToString(envFile, "UTF-8")));
		env.appGenerationTime = new Date().getTime();
		FileUtils.writeStringToFile(envFile, JSON.stringify(env), "UTF-8");
		var backedUp = false;
		try {
			if (output.target.exists()) {
				if (!output.target.renameTo(output.backup)) {
					throw new Error("Unable to preserve the previous Svelte production output.");
				}
				backedUp = true;
			}
			if (!output.staging.renameTo(output.target)) {
				throw new Error("Unable to atomically publish the staged Svelte production output.");
			}
			if (backedUp && output.backup.exists()) {
				try {
					FileUtils.deleteDirectory(output.backup);
				} catch (ignoredCleanup) {
					frontendStudioLog("[Svelte production] The previous output backup could not be removed: " + output.backup, true);
				}
			}
		} catch (e) {
			if (!output.target.exists() && backedUp && output.backup.exists()) {
				output.backup.renameTo(output.target);
			}
			throw e;
		} finally {
			if (output.staging.exists()) {
				FileUtils.deleteDirectory(output.staging);
			}
		}
	}

	function frontendDevStateFile(request, info) {
		var generatedRoot = frontendGeneratedRootFile(request, info);
		return generatedRoot ? new File(generatedRoot, ".flow-svelte-dev.json") : null;
	}

	function frontendDevViewersFile(request, info) {
		var generatedRoot = frontendGeneratedRootFile(request, info);
		return generatedRoot ? new File(generatedRoot, ".flow-svelte-viewers.json") : null;
	}

	function frontendPositiveEnvironmentNumber(name, fallback) {
		var value = Number(String(JavaSystem.getenv(String(name)) || ""));
		return isFinite(value) && value > 0 ? value : Number(fallback);
	}

	function frontendDevIdlePolicy() {
		return {
			firstViewerTimeoutMs: frontendPositiveEnvironmentNumber(
				"FLOW_SVELTE_DEV_FIRST_CLIENT_TIMEOUT_MS", 15 * 60 * 1000),
			noViewerTimeoutMs: frontendPositiveEnvironmentNumber(
				"FLOW_SVELTE_DEV_IDLE_TIMEOUT_MS", 2 * 60 * 1000),
			viewerStaleMs: frontendPositiveEnvironmentNumber(
				"FLOW_SVELTE_DEV_VIEWER_STALE_MS", 90 * 1000),
			pollMs: frontendPositiveEnvironmentNumber(
				"FLOW_SVELTE_DEV_IDLE_POLL_MS", 1000)
		};
	}

	function frontendDevLifecycle() {
		return loadEngineModule("frontend-dev-lifecycle.js");
	}

	function frontendDevTerminal(entry) {
		return entry && /^(?:stopped|exited)$/.test(String(entry.status || ""));
	}

	function frontendConnects(host, port, timeoutMs) {
		if (!port) {
			return false;
		}
		var InetSocketAddress = Packages.java.net.InetSocketAddress;
		var Socket = Packages.java.net.Socket;
		var socket = null;
		try {
			socket = new Socket();
			socket.connect(new InetSocketAddress(String(host || "127.0.0.1"), Number(port)), Number(timeoutMs || 300));
			return true;
		} catch (e) {
			return false;
		} finally {
			try {
				if (socket) {
					socket.close();
				}
			} catch (ignored) {
			}
		}
	}

	function frontendDevHealthUrl(entry) {
		if (!entry || !entry.port) {
			return "";
		}
		var path = String(entry.proxyPath || "/").trim();
		if (!path) {
			path = "/";
		} else if (path.charAt(0) !== "/") {
			path = "/" + path;
		}
		return "http://127.0.0.1:" + Number(entry.port) + path;
	}

	function frontendDevHttpReady(entry, timeoutMs) {
		var url = frontendDevHealthUrl(entry);
		if (!url) {
			return false;
		}
		var connection = null;
		try {
			connection = new Packages.java.net.URL(url).openConnection();
			connection.setRequestProperty("X-Flow-Dev-Health", "1");
			var timeout = Math.max(100, Number(timeoutMs || 500));
			connection.setConnectTimeout(timeout);
			connection.setReadTimeout(timeout);
			connection.setUseCaches(false);
			if (typeof connection.setInstanceFollowRedirects === "function") {
				connection.setInstanceFollowRedirects(false);
			}
			var status = Number(connection.getResponseCode());
			return status >= 200 && status < 400;
		} catch (e) {
			return false;
		} finally {
			try {
				if (connection && typeof connection.disconnect === "function") {
					connection.disconnect();
				}
			} catch (_ignoreDevHealthDisconnect) {
			}
		}
	}

	function frontendWaitForDevHttp(entry, process, waitMs) {
		var deadline = JavaSystem.currentTimeMillis() + Math.max(1, Number(waitMs || 1));
		do {
			if (frontendDevHttpReady(entry, 500)) {
				return true;
			}
			if (process && typeof process.isAlive === "function" && !process.isAlive()) {
				return false;
			}
			try {
				Packages.java.lang.Thread.sleep(50);
			} catch (_ignoreDevHealthWait) {
				return false;
			}
		} while (JavaSystem.currentTimeMillis() < deadline);
		return frontendDevHttpReady(entry, 500);
	}

	function frontendProcessAlive(pid) {
		if (!pid) {
			return false;
		}
		try {
			var optional = Packages.java.lang.ProcessHandle.of(Packages.java.lang.Long.valueOf(String(pid)));
			return optional && optional.isPresent() && optional.get().isAlive();
		} catch (e) {
			return false;
		}
	}

	function frontendDevAlive(entry) {
		if (!entry) {
			return false;
		}
		if (frontendDevTerminal(entry)) {
			return false;
		}
		if (entry.status === "prepared") {
			return true;
		}
		if (entry.status === "starting" && entry.setupProcess
				&& typeof entry.setupProcess.isAlive === "function" && entry.setupProcess.isAlive()) {
			return true;
		}
		if (entry.process && typeof entry.process.isAlive === "function" && entry.process.isAlive()) {
			return true;
		}
		if (frontendProcessAlive(entry.pid)) {
			return true;
		}
		return frontendConnects("127.0.0.1", entry.port, 300);
	}

	function frontendReadDevState(request, info) {
		var file = frontendDevStateFile(request, info);
		if (!file || !file.isFile()) {
			return null;
		}
		try {
			var entry = JSON.parse(String(FileUtils.readFileToString(file, "UTF-8")));
			if (!entry.status && (entry.url || entry.port)) {
				entry.status = "running";
			}
			entry.stateFile = String(file.getAbsolutePath());
			entry._stateModifiedAt = Number(file.lastModified());
			entry.detected = "stateFile";
			return entry;
		} catch (e) {
			try {
				file["delete"]();
			} catch (_ignoreDeleteState) {
			}
			return null;
		}
	}

	function frontendDevStateTimestamp(entry) {
		if (!entry) {
			return 0;
		}
		var timestamp = Number(entry._stateModifiedAt || 0);
		["lastTransitionAt", "stoppedAt", "startedAt"].forEach(function (name) {
			var parsed = Date.parse(String(entry[name] || ""));
			if (isFinite(parsed)) {
				timestamp = Math.max(timestamp, parsed);
			}
		});
		return timestamp;
	}

	function frontendPersistedDevStateWins(cached, persisted, cachedAlive, persistedAlive) {
		if (!persisted) {
			return false;
		}
		if (!cached) {
			return true;
		}
		var cachedTime = frontendDevStateTimestamp(cached);
		var persistedTime = frontendDevStateTimestamp(persisted);
		var cachedPid = Number(cached.pid || 0);
		var persistedPid = Number(persisted.pid || 0);
		if (persistedAlive && !cachedAlive) {
			return true;
		}
		if (persistedTime <= cachedTime) {
			return false;
		}
		if (frontendDevTerminal(persisted)) {
			return true;
		}
		if (persistedAlive && cachedPid !== persistedPid) {
			return true;
		}
		return persistedAlive && String(persisted.status || "") !== String(cached.status || "");
	}

	function frontendReconcileDevEntry(cached, persisted) {
		if (!cached) {
			return persisted;
		}
		if (!persisted) {
			return cached;
		}
		var cachedPid = Number(cached.pid || 0);
		var persistedPid = Number(persisted.pid || 0);
		if (cachedPid > 0 && cachedPid === persistedPid) {
			var runtimeFields = {
				process: cached.process,
				setupProcess: cached.setupProcess,
				logPump: cached.logPump,
				idleThread: cached.idleThread,
				activationThread: cached.activationThread
			};
			Object.assign(cached, persisted);
			Object.keys(runtimeFields).forEach(function (name) {
				if (runtimeFields[name]) {
					cached[name] = runtimeFields[name];
				}
			});
			return cached;
		}
		return frontendPersistedDevStateWins(cached, persisted,
			frontendDevAlive(cached), frontendDevAlive(persisted)) ? persisted : cached;
	}

	function frontendReadDevLogState(request, info) {
		var generatedRoot = frontendGeneratedRootFile(request, info);
		var logFile = generatedRoot ? new File(generatedRoot, "vite-dev.log") : null;
		if (!logFile || !logFile.isFile()) {
			return null;
		}
		try {
			var text = String(FileUtils.readFileToString(logFile, "UTF-8"));
			var match = /https?:\/\/(?:localhost|127\.0\.0\.1):(\d+)/.exec(text);
			if (!match) {
				return null;
			}
			var port = Number(match[1]);
			if (!frontendConnects("127.0.0.1", port, 300)) {
				return null;
			}
			var projectRoot = frontendProjectRootFile(request);
			return {
				url: "http://localhost:" + port + "/",
				port: port,
				pid: frontendPidForPort(port),
				projectRoot: projectRoot ? String(projectRoot.getAbsolutePath()) : "",
				generatedRoot: String(generatedRoot.getAbsolutePath()),
				logFile: String(logFile.getAbsolutePath()),
				startedAt: new Date(logFile.lastModified()).toISOString(),
				detected: "viteLog"
			};
		} catch (e) {
			return null;
		}
	}

	function frontendWriteDevState(request, info, entry) {
		var file = frontendDevStateFile(request, info);
		if (!file || !entry) {
			return;
		}
		var proxyState = frontendDevProxyService().stateFields(entry);
		var state = {
			url: entry.url || "",
			localUrl: proxyState.localUrl,
			publicBaseUrl: proxyState.publicBaseUrl,
			proxyKey: proxyState.proxyKey,
			proxyPath: proxyState.proxyPath,
			proxyActive: proxyState.proxyActive,
			port: entry.port || 0,
			pid: entry.pid || 0,
			projectRoot: entry.projectRoot || "",
			generatedRoot: entry.generatedRoot || "",
			logFile: entry.logFile || "",
			previousLogFile: entry.previousLogFile || "",
			startedAt: entry.startedAt || new Date().toISOString(),
			status: entry.status || "running",
			setupLogFile: entry.setupLogFile || "",
			setupRoot: entry.setupRoot
				? String(entry.setupRoot.getAbsolutePath ? entry.setupRoot.getAbsolutePath() : entry.setupRoot)
				: "",
			setupFingerprint: entry.setupFingerprint || "",
			setupKind: entry.setupKind || "",
			idlePolicy: entry.idlePolicy || null,
			dependencyFingerprint: entry.dependencyFingerprint || "",
			dependencyManifestFingerprint: entry.dependencyManifestFingerprint || "",
			restartCount: Number(entry.restartCount || 0),
			previousPid: Number(entry.previousPid || 0),
			viewerCount: Number(entry.viewerCount || 0),
			viewerIds: entry.viewerIds || [],
			firstViewerAt: entry.firstViewerAt || "",
			lastViewerAt: entry.lastViewerAt || "",
			lastViewerGoneAt: entry.lastViewerGoneAt || "",
			lastViewerTransitionAt: entry.lastViewerTransitionAt || "",
			lastTransitionAt: entry.lastTransitionAt || entry.startedAt || "",
			stoppedAt: entry.stoppedAt || "",
			stopReason: entry.stopReason || "",
			exitCode: entry.exitCode === null || entry.exitCode === undefined
				? null
				: Number(entry.exitCode),
			exitLogTail: entry.exitLogTail || ""
		};
		frontendWriteFile(file, JSON.stringify(state, null, 2) + "\n");
		entry.stateFile = String(file.getAbsolutePath());
	}

	function frontendDeleteDevState(request, info) {
		var file = frontendDevStateFile(request, info);
		if (file && file.isFile()) {
			try {
				file["delete"]();
			} catch (e) {
			}
		}
	}

	function frontendDeleteDevViewers(request, info) {
		var file = frontendDevViewersFile(request, info);
		if (file && file.isFile()) {
			try {
				file["delete"]();
			} catch (e) {
			}
		}
	}

	function frontendReadDevViewers(request, info) {
		var file = frontendDevViewersFile(request, info);
		if (!file || !file.isFile()) {
			return { viewers: [] };
		}
		try {
			var state = JSON.parse(String(FileUtils.readFileToString(file, "UTF-8")));
			return state && Array.isArray(state.viewers) ? state : { viewers: [] };
		} catch (e) {
			return null;
		}
	}

	function frontendCommandOutput(args) {
		try {
			var pb = new Packages.java.lang.ProcessBuilder(javaStringList(args));
			pb.redirectErrorStream(true);
			var process = pb.start();
			// the output is a few lines, kept in the pipe until read: lsof can hang on a machine, and the launch with it
			if (!process.waitFor(5, Packages.java.util.concurrent.TimeUnit.SECONDS)) {
				process.destroyForcibly();
				return "";
			}
			return String(frontendReadProcessOutput(process.getInputStream(), "Svelte dev state") || "");
		} catch (e) {
			return "";
		}
	}

	function frontendPidForPort(port) {
		if (!port) {
			return 0;
		}
		var lsof = new File("/usr/sbin/lsof").isFile() ? "/usr/sbin/lsof" : "lsof";
		var output = frontendCommandOutput([lsof, "-nP", "-iTCP:" + Number(port), "-sTCP:LISTEN", "-t"]);
		var lines = output.split(/\r?\n/);
		for (var i = 0; i < lines.length; i++) {
			var pid = Number(String(lines[i] || "").trim());
			if (pid > 0) {
				return pid;
			}
		}
		return 0;
	}

	function frontendDevEntry(request, info) {
		var key = frontendDevKey(request, info);
		var cachedEntry = runtimeState.frontendDevServers[key];
		var persistedEntry = frontendReadDevState(request, info);
		var entry = frontendReconcileDevEntry(cachedEntry, persistedEntry);
		if (entry && entry !== cachedEntry) {
			if (cachedEntry && /^(?:starting|prepared)$/.test(String(cachedEntry.status || ""))
					&& String(entry.status || "") === "running") {
				cachedEntry.cancelled = true;
				frontendDestroyJavaProcess(cachedEntry.setupProcess);
			}
			runtimeState.frontendDevServers[key] = entry;
		}
		if (entry && entry.status === "starting") {
			frontendFinishPreparation(entry, false);
		}
		if (entry && entry.status === "failed") {
			return entry;
		}
		if (entry && !frontendDevAlive(entry)) {
			frontendUnregisterDevProxy(entry);
			delete runtimeState.frontendDevServers[key];
			if (!frontendDevTerminal(entry)) {
				frontendDeleteDevState(request, info);
			}
			entry = null;
		}
		if (entry && /^(?:starting|prepared)$/.test(String(entry.status || ""))) {
			return entry;
		}
		if (entry && !frontendWaitForDevHttp(entry, entry.process, 1500)) {
			frontendUnregisterDevProxy(entry);
			if (entry.process) {
				frontendDestroyDevProcess(entry, "dev-http-unavailable");
			}
			delete runtimeState.frontendDevServers[key];
			frontendDeleteDevState(request, info);
			entry = null;
		}
		if (entry && frontendEnsureDevProxy(request, entry)) {
			frontendStartDevIdleWatcher(request, null, info, entry);
			return entry;
		}
		if (entry) {
			frontendDestroyDevProcess(entry, "proxy-route-unavailable");
			delete runtimeState.frontendDevServers[key];
			frontendDeleteDevState(request, info);
			return null;
		}
		entry = frontendReadDevState(request, info);
		if (frontendDevTerminal(entry)) {
			return null;
		}
		if (entry && entry.status === "starting") {
			frontendFinishPreparation(entry, false);
		}
		if (entry && /^(?:starting|prepared)$/.test(String(entry.status || ""))) {
			runtimeState.frontendDevServers[key] = entry;
			return entry;
		}
		if (entry && frontendDevAlive(entry) && frontendWaitForDevHttp(entry, null, 1500)
				&& frontendEnsureDevProxy(request, entry)) {
			runtimeState.frontendDevServers[key] = entry;
			frontendStartDevIdleWatcher(request, null, info, entry);
			return entry;
		}
		if (entry && !frontendDevTerminal(entry)) {
			frontendDeleteDevState(request, info);
		}
		entry = frontendReadDevLogState(request, info);
		if (entry && frontendDevAlive(entry) && frontendWaitForDevHttp(entry, null, 1500)
				&& frontendEnsureDevProxy(request, entry)) {
			runtimeState.frontendDevServers[key] = entry;
			frontendWriteDevState(request, info, entry);
			frontendStartDevIdleWatcher(request, null, info, entry);
			return entry;
		}
		if (entry && frontendDevAlive(entry)) {
			frontendDestroyDevProcess(entry, "proxy-route-unavailable");
		}
		return null;
	}

	function frontendLastDevDetails(request, info) {
		var state = frontendReadDevState(request, info);
		return frontendDevTerminal(state) ? frontendDevDetails(state) : {};
	}

	function frontendDevDetails(entry) {
		if (!entry) {
			return {};
		}
		return {
			url: entry.url,
			localUrl: entry.localUrl || "",
			proxyPath: entry.proxyPath || "",
			proxyActive: entry.proxyActive === true,
			port: entry.port,
			projectRoot: entry.projectRoot,
			generatedRoot: entry.generatedRoot,
			logFile: entry.logFile,
			previousLogFile: entry.previousLogFile || "",
			startedAt: entry.startedAt,
			pid: entry.pid || 0,
			stateFile: entry.stateFile || "",
			status: entry.status || "running",
			idlePolicy: entry.idlePolicy || null,
			dependencyFingerprint: entry.dependencyFingerprint || "",
			dependencyManifestFingerprint: entry.dependencyManifestFingerprint || "",
			restartCount: Number(entry.restartCount || 0),
			previousPid: Number(entry.previousPid || 0),
			viewerCount: Number(entry.viewerCount || 0),
			viewerIds: entry.viewerIds || [],
			firstViewerAt: entry.firstViewerAt || "",
			lastViewerAt: entry.lastViewerAt || "",
			lastViewerGoneAt: entry.lastViewerGoneAt || "",
			lastViewerTransitionAt: entry.lastViewerTransitionAt || "",
			lastTransitionAt: entry.lastTransitionAt || "",
			stoppedAt: entry.stoppedAt || "",
			stopReason: entry.stopReason || "",
			exitCode: entry.exitCode === null || entry.exitCode === undefined
				? null
				: Number(entry.exitCode),
			exitLogTail: entry.exitLogTail || "",
			setupKind: entry.setupKind || "",
			error: entry.error || null
		};
	}

	/**
	 * Node.js, npm and npx build: a server runs them only when its configuration runs the builds started from the
	 * web Studio (server_build studio or all). An engine before this setting always builds. The authoring companion
	 * (reading and editing the Flow Svelte sources for the trees of the Studio and the MCP) is not a build: it always
	 * runs, with its tooling.
	 */
	function frontendCheckServerBuild(name) {
		if (!/^(node|npm|npx)$/.test(String(name))) {
			return;
		}
		var allowed = true;
		try {
			allowed = !!Packages.com.twinsoft.convertigo.engine.Engine.isServerBuildAllowed();
		} catch (e) {
			// an engine without the setting
		}
		if (!allowed) {
			var error = new Error("This server does not run the builds started from the web Studio: " + name + " cannot run.");
			error.code = "FRONTBUILDER_SERVER_BUILD_NOT_ALLOWED";
			error.hint = "Set server_build to studio or all in the configuration of the server.";
			throw error;
		}
	}

	var FRONTEND_AUTHORING_SCRIPTS = ["src-builder/frontDocumentCli.ts", "src-builder/sourceMutateCli.ts"];

	function frontendScriptPurpose(script) {
		return FRONTEND_AUTHORING_SCRIPTS.indexOf(String(script || "")) !== -1 ? "authoring" : "build";
	}

	// purpose "authoring" for the companion that reads and edits the sources, else a build
	function frontendExecutable(name, purpose) {
		if (purpose !== "authoring") {
			frontendCheckServerBuild(name);
		}
		var path = String(Packages.java.lang.System.getenv("PATH") || "");
		var parts = path.split(String(File.pathSeparator));
		var home = String(Packages.java.lang.System.getProperty("user.home") || "");
		["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"].forEach(function (dir) {
			parts.push(dir);
		});
		var nvmRoot = new File(home, ".nvm/versions/node");
		var versions = nvmRoot.listFiles();
		if (versions) {
			versions = Arrays.asList(versions).toArray();
			versions.sort(function (a, b) {
				return String(b.getName()).localeCompare(String(a.getName()));
			});
			versions.forEach(function (version) {
				parts.push(String(new File(version, "bin").getAbsolutePath()));
			});
		}
		// On Windows a program is <name>.exe or <name>.cmd: a file without extension beside them (the sh script the Node
		// installer adds for Git Bash) passes canExecute() but cannot be started.
		var windows = Packages.com.twinsoft.convertigo.engine.Engine.isWindows();
		var names = windows ? [String(name) + ".exe", String(name) + ".cmd"] : [String(name)];
		for (var i = 0; i < parts.length; i++) {
			for (var n = 0; n < names.length; n++) {
				var candidate = new File(parts[i], names[n]);
				if (candidate.isFile() && candidate.canExecute()) {
					return String(candidate.getAbsolutePath());
				}
			}
		}
		if (/^(node|npm|npx)$/.test(String(name))) {
			var ProcessUtils = Packages.com.twinsoft.convertigo.engine.util.ProcessUtils;
			var version = String(ProcessUtils.getDefaultNodeVersion());
			var expectedDir = ProcessUtils.getDefaultNodeDir();
			var expectedBin = windows || expectedDir && expectedDir.getName() === "bin" ? expectedDir : new File(expectedDir, "bin");
			var executableName = String(name) + (windows ? name === "node" ? ".exe" : ".cmd" : "");
			var expected = new File(expectedBin, executableName);
			if (!expected.isFile()) {
				frontendStudioLog("[Svelte frontbuilder] Installing managed Node.js " + version + " in the Convertigo workspace.");
			}
			var nodeDir = ProcessUtils.getNodeDir(version);
			var managed = new File(nodeDir, executableName);
			if (managed.isFile()) {
				return String(managed.getAbsolutePath());
			}
			var error = new Error("Managed Node.js " + version + " did not provide " + executableName + ".");
			error.code = "FRONTBUILDER_NODE_INSTALL_FAILED";
			error.hint = "Check Convertigo workspace permissions and access to nodejs.org.";
			throw error;
		}
		return name;
	}

	function frontendExecutablePathPrefix(executable) {
		var parent = new File(String(executable || "")).getParentFile();
		return parent ? String(parent.getAbsolutePath()) + File.pathSeparator : "";
	}

	function frontendProviderService() {
		if (!frontendProviderServiceModule) {
			frontendProviderServiceModule = loadEngineModule("frontend-provider-service.js");
		}
		return frontendProviderServiceModule;
	}

	function frontendProviderEnv() {
		return {
			canonical: function (path) {
				return String(new File(String(path || "")).getCanonicalPath());
			},
			resolve: function (root, path) {
				return String(new File(new File(String(root || "")), String(path || "")).getCanonicalPath());
			},
			fileInfo: function (path) {
				var file = new File(String(path || ""));
				return {
					exists: file.isFile(),
					size: file.isFile() ? Number(file.length()) : -1,
					mtime: file.isFile() ? Number(file.lastModified()) : -1
				};
			},
			readText: function (path) {
				return String(FileUtils.readFileToString(new File(String(path)), "UTF-8"));
			},
			sha256Text: sha256Hex,
			sha256File: function (path) {
				return sha256FileHex(new File(String(path)));
			}
		};
	}

	function clearFrontendProviderState() {
		frontendProviderService().clear(runtimeState.frontendProviders);
	}

	function frontendProviderSelection(resourceRoot, script) {
		var toolRoot = frontendSvelteToolRoot(resourceRoot, script);
		var selection = frontendProviderService().select(
			String(toolRoot.getCanonicalPath()),
			script,
			runtimeState.frontendProviders,
			frontendProviderEnv()
		);
		selection.toolRoot = toolRoot;
		return selection;
	}

	function frontendRejectProvider(selection, error) {
		if (!selection || selection.kind !== "compiled") {
			return;
		}
		frontendProviderService().reject(selection, runtimeState.frontendProviders,
			String(error && error.message || error || "provider launch failed"));
	}

	function frontendProviderKey(selection) {
		return String(selection.kind || "tsx") + "\n"
			+ String(selection.reason || "") + "\n" + String(selection.signature || "");
	}

	function frontendSvelteToolRoot(resourceRoot, script) {
		function usable(root) {
			if (!root || !root.isDirectory()) {
				return null;
			}
			var scriptFile = new File(root, script);
			if (!scriptFile.isFile()) {
				return null;
			}
			return root;
		}
		var root = usable(resourceRoot);
		if (root) {
			return root;
		}
		var configuredRoot = String(Packages.java.lang.System.getenv("FLOW_FRONTBUILDER_RESOURCE_ROOT") || "").trim();
		root = configuredRoot ? usable(new File(configuredRoot)) : null;
		if (root) {
			return root;
		}
		var loadedRoot = loadedProjectRootForName("lib_flow_frontbuilder_svelte");
		root = loadedRoot ? usable(new File(loadedRoot, sourcePaths().path("frontbuilder/svelte"))) : null;
		if (root) {
			return root;
		}
		var engineFlowDir = engineDir();
		var engineProjectDir = engineFlowDir && flowProjectRootFromFlowDir(engineFlowDir);
		var gitRoot = engineProjectDir && engineProjectDir.getParentFile();
		root = gitRoot ? usable(new File(gitRoot, "c8oprj-lib-flow-frontbuilder-svelte/" + sourcePaths().path("frontbuilder/svelte"))) : null;
		return root || resourceRoot;
	}

	function frontendTsxCommandForToolRoot(toolRoot, script, args) {
		args = args || [];
		var scriptFile = new File(toolRoot, script);
		var tsxCli = new File(toolRoot, "node_modules/tsx/dist/cli.mjs");
		var purpose = frontendScriptPurpose(script);
		if (tsxCli.isFile()) {
			var command = [frontendExecutable("node", purpose), String(tsxCli.getAbsolutePath()), String(scriptFile.getAbsolutePath())];
			args.forEach(function (arg) {
				command.push(arg);
			});
			return command;
		}
		var fallback = [frontendExecutable("npm", purpose), "--prefix", String(toolRoot.getAbsolutePath()), "exec", "--", "tsx", String(scriptFile.getAbsolutePath())];
		args.forEach(function (arg) {
			fallback.push(arg);
		});
		return fallback;
	}

	function frontendTsxCommand(resourceRoot, script, args) {
		return frontendTsxCommandForToolRoot(frontendSvelteToolRoot(resourceRoot, script), script, args);
	}

	function frontendProviderCommand(resourceRoot, script, args) {
		args = args || [];
		var selection = frontendProviderSelection(resourceRoot, script);
		var command;
		if (selection.kind === "compiled") {
			command = [frontendExecutable("node", frontendScriptPurpose(script)), String(selection.bundle)];
			args.forEach(function (arg) { command.push(arg); });
		} else {
			command = frontendTsxCommandForToolRoot(selection.toolRoot, script, args);
		}
		selection.command = command;
		selection.key = frontendProviderKey(selection);
		return selection;
	}

	function freePort() {
		var socket = new Packages.java.net.ServerSocket(0);
		try {
			return socket.getLocalPort();
		} finally {
			socket.close();
		}
	}

	function javaStringList(values) {
		var list = new java.util.ArrayList();
		for (var i = 0; i < values.length; i++) {
			list.add(String(values[i]));
		}
		return list;
	}

	function frontendStudioLog(message, warn) {
		try {
			var engine = Packages.com.twinsoft.convertigo.engine.Engine;
			var log = engine.logStudio || engine.logEngine;
			if (warn === true) {
				log.warn(String(message));
			} else {
				log.info(String(message));
			}
		} catch (e) {
		}
		frontendLogAppend(frontendCurrentLog.get(), (warn === true ? "warning: " : "") + String(message));
	}

	// The output of the frontbuilder actions of a project (generation, installs, builds, development server), kept for
	// the Build panel of the Studio, which reads the lines it did not show yet (frontbuilder.svelte.logs). The actions
	// run with the log of their project as the current log of their thread, which the development server and the
	// background production build carry to their own threads. Shared by the runtimes, with Java objects only.
	var FRONTEND_LOG_LINES = 2000;
	var localFrontendLogs = new Packages.java.util.concurrent.ConcurrentHashMap();
	var frontendCurrentLog = new Packages.java.lang.ThreadLocal();

	function frontendLog(key) {
		var logs = sharedServerJavaMap("flow.frontbuilder.logs", localFrontendLogs);
		var log = logs.get(String(key));
		if (log == null) {
			var created = new Packages.java.util.concurrent.ConcurrentHashMap();
			created.put("lines", new Packages.java.util.ArrayList());
			created.put("next", new Packages.java.util.concurrent.atomic.AtomicLong(0));
			created.put("lock", new Packages.java.util.concurrent.locks.ReentrantLock());
			logs.putIfAbsent(String(key), created);
			log = logs.get(String(key));
		}
		return log;
	}

	function frontendLogAppend(log, text) {
		if (!log) {
			return;
		}
		var lock = log.get("lock");
		lock.lock();
		try {
			var lines = log.get("lines");
			String(text).split(/\r?\n/).forEach(function (line) {
				lines.add(line);
				if (lines.size() > FRONTEND_LOG_LINES) {
					lines.remove(0);
				}
				log.get("next").incrementAndGet();
			});
		} finally {
			lock.unlock();
		}
	}

	// @return the lines from the position since (from the oldest kept when it is older) and the next position
	function frontendLogRead(log, since) {
		var lock = log.get("lock");
		lock.lock();
		try {
			var lines = log.get("lines");
			var next = Number(log.get("next").get());
			var first = next - lines.size();
			var position = Math.floor(Number(since) || 0);
			var from = Math.max(first, Math.min(position, next));
			var out = [];
			for (var i = from - first; i < lines.size(); i++) {
				out.push(String(lines.get(i)));
			}
			return { lines: out, next: next, skipped: Math.max(0, first - position) };
		} finally {
			lock.unlock();
		}
	}

	function withFrontendLog(log, callback) {
		var previous = frontendCurrentLog.get();
		frontendCurrentLog.set(log);
		try {
			return callback();
		} finally {
			if (previous) {
				frontendCurrentLog.set(previous);
			} else {
				frontendCurrentLog.remove();
			}
		}
	}

	function frontendLogKey(request) {
		try {
			return String(frontendDevKey(request, frontbuilderSettingsForRequest(request)) || "");
		} catch (e) {
			return "";
		}
	}

	function frontendLogsRequest(request) {
		var key = frontendLogKey(request);
		if (!key) {
			return { ok: true, lines: [], next: 0, skipped: 0 };
		}
		var payload = request.action && request.action.payload || {};
		var read = frontendLogRead(frontendLog(key), payload.since);
		return { ok: true, lines: read.lines, next: read.next, skipped: read.skipped };
	}

	function frontendLogTail(file, maxLines) {
		try {
			if (!file || !file.isFile()) {
				return "";
			}
			var lines = String(FileUtils.readFileToString(file, "UTF-8")).split(/\r?\n/);
			var start = Math.max(0, lines.length - (maxLines || 80));
			return lines.slice(start).join("\n").trim();
		} catch (e) {
			return "";
		}
	}

	function frontendRotateLogFile(logFile) {
		if (!logFile) {
			return null;
		}
		var previousLogFile = new File(logFile.getParentFile(), "vite-dev.previous.log");
		try {
			if (logFile.isFile()) {
				try {
					replaceFile(logFile, previousLogFile);
				} catch (moveError) {
					// a log the previous Vite still writes: copied, then emptied
					FileUtils.copyFile(logFile, previousLogFile);
					FileUtils.writeStringToFile(logFile, "", "UTF-8");
				}
			}
		} catch (e) {
			frontendStudioLog("[Svelte dev] Unable to preserve previous Vite log: " + String(e), true);
		}
		return previousLogFile;
	}

	function frontendStartLogPump(process, logFile, label) {
		var Runnable = Packages.java.lang.Runnable;
		var Thread = Packages.java.lang.Thread;
		var BufferedReader = Packages.java.io.BufferedReader;
		var FileOutputStream = Packages.java.io.FileOutputStream;
		var InputStreamReader = Packages.java.io.InputStreamReader;
		var OutputStreamWriter = Packages.java.io.OutputStreamWriter;
		var PrintWriter = Packages.java.io.PrintWriter;
		logFile.getParentFile().mkdirs();
		var projectLog = frontendCurrentLog.get();
		var thread = new Thread(new JavaAdapter(Runnable, {
			run: function () {
				if (projectLog) {
					frontendCurrentLog.set(projectLog);
				}
				var reader = null;
				var writer = null;
				try {
					reader = new BufferedReader(new InputStreamReader(process.getInputStream(), "UTF-8"));
					writer = new PrintWriter(new OutputStreamWriter(new FileOutputStream(logFile, true), "UTF-8"), true);
					var line;
					while ((line = reader.readLine()) !== null) {
						line = String(line);
						writer.println(line);
						frontendStudioLog("[" + label + "] " + line);
					}
				} catch (e) {
					var expected = /(?:stream|pipe) closed/i.test(String(e || ""));
					try {
						expected = expected || !process || !process.isAlive();
					} catch (_ignoreLogPumpState) {
					}
					frontendStudioLog("[" + label + "] log pump stopped: " + String(e), !expected);
				} finally {
					try {
						if (reader) {
							reader.close();
						}
					} catch (e1) {
					}
					try {
						if (writer) {
							writer.close();
						}
					} catch (e2) {
					}
				}
			}
		}), "Flow Svelte dev log");
		thread.setDaemon(true);
		thread.start();
		return thread;
	}

	function frontendFinalizeDevState(request, info, entry, status, reason) {
		if (!entry) {
			return;
		}
		var now = new Date().toISOString();
		entry.status = String(status || "stopped");
		entry.stopReason = String(reason || entry.stopReason || "");
		entry.stoppedAt = entry.stoppedAt || now;
		entry.lastTransitionAt = now;
		frontendWriteDevState(request, info, entry);
	}

	function frontendStartDevIdleWatcher(request, blocks, info, entry) {
		if (!entry || entry.idleThreadStarted === true || frontendDevTerminal(entry)
				|| !/^(?:running|starting)$/.test(String(entry.status || "running"))) {
			return;
		}
		var watcherRequest = JSON.parse(JSON.stringify(request || {}));
		watcherRequest.engineSource = watcherRequest.engineSource || JSON.stringify(projectEngineDefinitionForRequest(request));
		entry.idlePolicy = entry.idlePolicy || frontendDevIdlePolicy();
		entry.idleThreadStarted = true;
		var Runnable = Packages.java.lang.Runnable;
		var Thread = Packages.java.lang.Thread;
		var thread = new Thread(new JavaAdapter(Runnable, {
			run: function () {
				try {
					while (entry.cancelled !== true && !frontendDevTerminal(entry)) {
						var key = frontendDevKey(request, info);
						var current = runtimeState.frontendDevServers[key];
						if (current && current !== entry
								&& (!entry.pid || Number(current.pid || 0) !== Number(entry.pid))) {
							return;
						}
						if (!frontendDevAlive(entry)) {
							if (!current || current === entry) {
								delete runtimeState.frontendDevServers[key];
								var stoppedState = frontendReadDevState(request, info);
								if (stoppedState && entry.pid
										&& Number(stoppedState.pid || 0) === Number(entry.pid)) {
									if (!frontendDevTerminal(stoppedState)) {
										var stoppedReason = String(stoppedState.stopReason || "");
										var requestedStop = String(stoppedState.status || "") === "stopping"
											|| stoppedReason !== "" && stoppedReason !== "process-exited";
										frontendFinalizeDevState(request, info, stoppedState,
											requestedStop ? "stopped" : "exited",
											stoppedReason || (requestedStop ? "manual" : "process-exited"));
									}
									frontendDeleteDevViewers(request, info);
								}
							}
							return;
						}
						var viewerState = frontendReadDevViewers(request, info);
						if (viewerState !== null) {
							var decision = frontendDevLifecycle().update(entry, viewerState,
								Number(new Date().getTime()));
							if (decision.changed) {
								frontendWriteDevState(request, info, entry);
							}
							if (decision.stopReason) {
								entry.stopReason = decision.stopReason;
								entry.status = "stopping";
								entry.lastTransitionAt = new Date().toISOString();
								frontendWriteDevState(request, info, entry);
								frontendStudioLog("[Svelte dev] Stopping idle Vite server: " + decision.stopReason + ".");
								frontendDestroyDevProcess(entry, decision.stopReason);
								if (runtimeState.frontendDevServers[key] === entry) {
									delete runtimeState.frontendDevServers[key];
								}
								frontendFinalizeDevState(request, info, entry, "stopped", decision.stopReason);
								frontendDeleteDevViewers(request, info);
								frontendScheduleProductionBuild(watcherRequest, blocks, decision.stopReason);
								return;
							}
						}
						Thread.sleep(Number(entry.idlePolicy.pollMs || 1000));
					}
				} catch (e) {
					frontendStudioLog("[Svelte dev] Idle watcher stopped: " + String(e), true);
				}
			}
		}), "Flow Svelte dev idle");
		thread.setDaemon(true);
		thread.start();
		entry.idleThread = thread;
	}

	function frontendStartDevExitWatcher(request, info, entry) {
		if (!entry || !entry.process || typeof entry.process.waitFor !== "function") {
			return;
		}
		var Runnable = Packages.java.lang.Runnable;
		var Thread = Packages.java.lang.Thread;
		var thread = new Thread(new JavaAdapter(Runnable, {
			run: function () {
				var exitCode = null;
				try {
					exitCode = Number(entry.process.waitFor());
				} catch (_ignoreDevWait) {
				}
				try {
					entry.exitCode = exitCode;
					entry.exitLogTail = frontendLogTail(new File(String(entry.logFile || "")), 80);
					frontendUnregisterDevProxy(entry);
					var key = frontendDevKey(request, info);
					var current = runtimeState.frontendDevServers[key];
					var persisted = frontendReadDevState(request, info);
					var currentMatches = current === entry
						|| (current && entry.pid && Number(current.pid) === Number(entry.pid));
					if (currentMatches) {
						delete runtimeState.frontendDevServers[key];
					}
					var persistedMatches = persisted && entry.pid
						&& Number(persisted.pid || 0) === Number(entry.pid);
					if (persistedMatches) {
						var finalEntry = Object.assign({}, entry, persisted);
						finalEntry.proxyActive = false;
						var persistedReason = String(persisted.stopReason || "");
						var requestedStop = entry.cancelled === true
							|| String(persisted.status || "") === "stopping"
							|| String(persisted.status || "") === "stopped"
							|| persistedReason !== "" && persistedReason !== "process-exited";
						frontendFinalizeDevState(request, info, finalEntry,
							requestedStop ? "stopped" : "exited",
							persistedReason || entry.stopReason
								|| (requestedStop ? "manual" : "process-exited"));
						frontendDeleteDevViewers(request, info);
					}
				} catch (e) {
					frontendStudioLog("[Svelte dev] Unable to clean stopped dev state: " + String(e), true);
				}
				if (entry.cancelled !== true) {
					frontendStudioLog("[Svelte dev] Vite stopped" +
						(exitCode === null ? "." : " with exit code " + exitCode + "."));
				}
			}
		}), "Flow Svelte dev exit");
		thread.setDaemon(true);
		thread.start();
		entry.exitThread = thread;
	}

	function frontendWaitForPort(host, port, process, timeoutMs) {
		var InetSocketAddress = Packages.java.net.InetSocketAddress;
		var Socket = Packages.java.net.Socket;
		var Thread = Packages.java.lang.Thread;
		var deadline = Number(new Date().getTime()) + Number(timeoutMs || 20000);
		while (Number(new Date().getTime()) < deadline) {
			if (process && typeof process.isAlive === "function" && !process.isAlive()) {
				return false;
			}
			var socket = null;
			try {
				socket = new Socket();
				socket.connect(new InetSocketAddress(String(host), Number(port)), 300);
				return true;
			} catch (e) {
			} finally {
				try {
					if (socket) {
						socket.close();
					}
				} catch (ignored) {
				}
			}
			Thread.sleep(250);
		}
		return false;
	}

	function frontendStudioBrowser(request, url, title, kind) {
		var projectName = frontendProjectName(request) || "project";
		var browserKind = String(kind || "preview");
		var debugPort = Number(request && request.browserDebugPort || 0);
		debugPort = isFinite(debugPort) && debugPort >= 1024 && debugPort <= 65535
			? Math.floor(debugPort) : 0;
		var browser = {
			id: "flow.frontend:" + projectName + ":" + browserKind,
			title: browserKind === "frontbuilder.svelte.dev"
				? projectName + " Frontend"
				: String(title || "Flow frontend"),
			project: projectName,
			url: String(url || ""),
			tooltip: String(url || ""),
			kind: browserKind
		};
		if (debugPort) {
			browser.debugPort = debugPort;
			browser.debugUrl = "http://127.0.0.1:" + debugPort;
		}
		if (browser.kind === "frontbuilder.svelte.dev") {
			browser.authoring = {
				protocol: "convertigo.flow.authoring.v1"
			};
		}
		return browser;
	}

	function frontendBrowserControlState(request, browser, waitMs) {
		var debugPort = Number(browser && browser.debugPort || request && request.browserDebugPort || 0);
		debugPort = isFinite(debugPort) && debugPort >= 1024 && debugPort <= 65535
			? Math.floor(debugPort) : 0;
		var ready = debugPort > 0 && frontendWaitForPort("127.0.0.1", debugPort, null, waitMs || 1);
		return {
			browserDebugPortRequested: debugPort,
			browserDebugPortMatched: ready,
			browserControlReady: ready,
			browserDebugUrl: debugPort ? "http://127.0.0.1:" + debugPort : ""
		};
	}

	function frontendNotifyStudioBrowser(request, browser) {
		if (!browser || String(request && request.origin || "") !== "mcp") {
			return;
		}
		try {
			Packages.com.twinsoft.convertigo.engine.flow.FlowEngineBridge.notifyStudioBrowser(JSON.stringify(browser));
		} catch (e) {
			frontendStudioLog("[Svelte dev] Unable to notify the Studio browser: " + String(e), true);
		}
	}

	function frontendLaunchVite(request, info, reusableTicket) {
		var settings = info.settings || {};
		var projectRoot = fileForProjectPath(new File("."), request.projectDir || "");
		var generatedRoot = frontendPrivateRootFile(projectRoot, settings, frontendProjectName(request));
		var nodeModules = new File(generatedRoot, "node_modules");
		if (!nodeModules.isDirectory()) {
			return failure("frontbuilder", {
				code: "FRONTBUILDER_APP_DEPENDENCIES_MISSING",
				message: "Svelte app dependencies were not installed before starting dev mode.",
				details: {
					generatedRoot: String(generatedRoot.getAbsolutePath()),
					nodeModules: String(nodeModules.getAbsolutePath()),
					install: {}
				}
			});
		}
		var prepared = frontendPrepareDevTsconfig(generatedRoot);
		if (!prepared.ok) {
			return failure("frontbuilder", {
				code: "FRONTBUILDER_DEV_TSCONFIG_MISSING",
				message: prepared.message,
				details: { generatedRoot: String(generatedRoot.getAbsolutePath()) }
			});
		}
		var npm = frontendExecutable("npm");
		frontendDeleteDevViewers(request, info);
		var port = freePort();
		// The application keeps its address when its server, stopped without a viewer, starts again: a tab left open on it
		// answers after a reload.
		var addresses = runtimeState.frontendDevAddresses;
		var projectFolder = Packages.java.nio.file.Files.readAttributes(frontendProjectRootFile(request).toPath(),
			Packages.java.nio.file.attribute.BasicFileAttributes);
		// a project created again in the place of another one has its own address
		var addressKey = frontendDevKey(request, info) + "|" + String(projectFolder.creationTime());
		var proxy = frontendRegisterDevProxy(request, port, reusableTicket || addresses[addressKey]);
		if (!proxy) {
			return failure("frontbuilder", {
				code: "FRONTBUILDER_DEV_PUBLIC_ROUTE_UNAVAILABLE",
				message: "Unable to create a public same-origin route for Svelte dev mode."
			});
		}
		addresses[addressKey] = proxy.ticket;
		var url = proxy.publicUrl;
		var logFile = new File(generatedRoot, "vite-dev.log");
		var previousLogFile = frontendRotateLogFile(logFile);
		var pb = new Packages.java.lang.ProcessBuilder(javaStringList([
			npm, "--prefix", String(generatedRoot.getAbsolutePath()), "exec", "--",
			"vite", "--host", "127.0.0.1", "--port", String(port), "--strictPort"
		]));
		pb.directory(generatedRoot);
		pb.redirectErrorStream(true);
		pb.environment().put("PATH", frontendExecutablePathPrefix(npm) + String(Packages.java.lang.System.getenv("PATH") || ""));
		pb.environment().put("FLOW_SVELTE_DEV_BASE", String(proxy.viteBase));
		frontendStudioLog("[Svelte dev] > " + npm + " --prefix " + generatedRoot.getAbsolutePath() + " exec -- vite --host 127.0.0.1 --port " + port + " --strictPort (public gateway base enabled)");
		var process;
		try {
			process = pb.start();
		} catch (startError) {
			Packages.com.twinsoft.convertigo.engine.Engine.theApp.reverseProxyManager
				.removeReverseProxyHttp(String(proxy.ticket));
			return failure("frontbuilder", {
				code: "FRONTBUILDER_DEV_START_FAILED",
				message: "Unable to launch Svelte dev mode: " + String(startError)
			});
		}
		var logPump = frontendStartLogPump(process, logFile, "Svelte dev");
		var healthEntry = {
			port: port,
			proxyPath: proxy.viteBase
		};
		if (!frontendWaitForPort("127.0.0.1", port, process, 20000)
				|| !frontendWaitForDevHttp(healthEntry, process, 20000)) {
			try {
				process.destroy();
			} catch (e) {
			}
			Packages.com.twinsoft.convertigo.engine.Engine.theApp.reverseProxyManager
				.removeReverseProxyHttp(String(proxy.ticket));
			var tail = frontendLogTail(logFile, 80);
			return failure("frontbuilder", {
				code: "FRONTBUILDER_DEV_START_FAILED",
				message: "Svelte dev mode did not start on " + url + ". See Studio log or " + logFile.getAbsolutePath() + ".",
				details: {
					url: url,
					port: port,
					generatedRoot: String(generatedRoot.getAbsolutePath()),
					logFile: String(logFile.getAbsolutePath()),
					logTail: tail
				}
			});
		}
		var startedAt = new Date().toISOString();
		var processPid = typeof process.pid === "function" ? Number(process.pid()) : 0;
		var entry = {
			url: url,
			localUrl: proxy.localUrl,
			publicBaseUrl: proxy.publicBaseUrl,
			proxyKey: proxy.ticket,
			proxyPath: proxy.viteBase,
			proxyActive: true,
			port: port,
			pid: frontendPidForPort(port) || processPid,
			projectRoot: String(projectRoot.getAbsolutePath()),
			generatedRoot: String(generatedRoot.getAbsolutePath()),
			logFile: String(logFile.getAbsolutePath()),
			previousLogFile: previousLogFile ? String(previousLogFile.getAbsolutePath()) : "",
			startedAt: startedAt,
			status: "running",
			idlePolicy: frontendDevIdlePolicy(),
			dependencyFingerprint: frontendDependencyFingerprint(generatedRoot, npm),
			dependencyManifestFingerprint: frontendDependencyManifestFingerprint(generatedRoot, npm),
			restartCount: 0,
			viewerCount: 0,
			viewerIds: [],
			lastTransitionAt: startedAt,
			logPump: logPump,
			process: process
		};
		return {
			ok: true,
			entry: entry
		};
	}

	function frontendDevWaitRequested(request) {
		var payload = request && request.action && request.action.payload || {};
		var value = payload.wait !== undefined ? payload.wait : request && request.wait;
		return value !== false && String(value).toLowerCase() !== "false";
	}

	function frontendStartDevNow(request, blocks, info) {
		var startedAt = JavaSystem.nanoTime();
		var install = frontendRunAction(request, blocks, "install");
		if (install.ok === false) {
			return install;
		}
		var steps = install.details && install.details.steps
			? install.details.steps.slice()
			: [];
		var launchStartedAt = JavaSystem.nanoTime();
		var launched = frontendLaunchVite(request, info);
		steps.push({
			action: "startVite",
			ok: launched.ok !== false,
			exitCode: launched.ok === false ? -1 : 0,
			skipped: false,
			durationMs: frontendDurationMs(launchStartedAt)
		});
		if (launched.ok === false) {
			launched.details = Object.assign({}, launched.details || {}, {
				steps: steps,
				durationMs: frontendDurationMs(startedAt)
			});
			return launched;
		}
		var entry = launched.entry;
		runtimeState.frontendDevServers[frontendDevKey(request, info)] = entry;
		frontendWriteDevState(request, info, entry);
		frontendStartDevExitWatcher(request, info, entry);
		frontendStartDevIdleWatcher(request, blocks, info, entry);
		var browser = frontendStudioBrowser(request, entry.url, "Svelte dev mode", "frontbuilder.svelte.dev");
		frontendNotifyStudioBrowser(request, browser);
		var details = frontendDevDetails(entry);
		details.steps = steps;
		details.durationMs = frontendDurationMs(startedAt);
		details.production = {
			scheduled: false,
			reason: "startup",
			cause: "dev-active",
			state: frontendObserveProductionState(request, info)
		};
		return {
			ok: true,
			title: "Svelte dev mode",
			message: "Svelte dev mode started.",
			openUrl: entry.url,
			browser: browser,
			details: details
		};
	}

	function frontendActivatePreparedDev(request, blocks, info, entry) {
		if (!entry || entry.cancelled === true || entry.status !== "prepared" || entry.activationStarted === true) {
			return null;
		}
		var key = frontendDevKey(request, info);
		if (runtimeState.frontendDevServers[key] !== entry) {
			return null;
		}
		entry.activationStarted = true;
		var launched = frontendLaunchVite(request, info);
		if (launched.ok === false) {
			entry.status = "failed";
			entry.error = {
				message: launched.message || "Svelte dev mode failed to start after dependency preparation.",
				details: launched.details || {}
			};
			frontendWriteDevState(request, info, entry);
			return launched;
		}
		var active = launched.entry;
		runtimeState.frontendDevServers[key] = active;
		frontendWriteDevState(request, info, active);
		frontendStartDevExitWatcher(request, info, active);
		frontendStartDevIdleWatcher(request, blocks, info, active);
		var browser = frontendStudioBrowser(request, active.url, "Svelte dev mode", "frontbuilder.svelte.dev");
		frontendNotifyStudioBrowser(request, browser);
		var production = {
			scheduled: false,
			reason: "startup",
			cause: "dev-active",
			state: frontendObserveProductionState(request, info)
		};
		frontendStudioLog("[Svelte dev] App dependencies are ready; Vite and the Studio viewer started automatically.");
		return {
			ok: true,
			entry: active,
			browser: browser,
			production: production
		};
	}

	// The application of a dev start whose builder dependencies were just prepared: generated from the sources it has
	// (the starter page of a bootstrap), its dependencies installed, as when the builder was ready already.
	function frontendContinueDevWithApp(request, blocks, info, entry) {
		try {
			var npm = frontendExecutable("npm");
			frontendPrepareGeneratedApp(request, blocks, info, entry, npm, frontendSvelteResourceRoot(request),
				frontendProjectRootFile(request), frontendGeneratedRootFile(request, info),
				{ PATH: frontendExecutablePathPrefix(npm) + String(Packages.java.lang.System.getenv("PATH") || "") });
		} catch (e) {
			entry.status = "failed";
			entry.error = { message: String(e && (e.message || e) || "Background app setup failed.") };
			frontendStudioLog("[Svelte dev] Background app setup failed: " + entry.error.message, true);
		}
		frontendWriteDevState(request, info, entry);
	}

	// A dev start goes on by itself up to Vite and the viewer: the builder dependencies, then the application (its
	// dependencies installed while the first page is written), then Vite, without waiting for a page or another call.
	function frontendStartDevActivationWatcher(request, blocks, info, entry) {
		if (!entry || entry.status === "failed") {
			return;
		}
		var Runnable = Packages.java.lang.Runnable;
		var Thread = Packages.java.lang.Thread;
		var thread = new Thread(new JavaAdapter(Runnable, {
			run: function () {
				try {
					if (entry.status === "starting") {
						frontendFinishPreparation(entry, true);
					}
					if (entry.setupKind !== "app" && entry.status === "prepared" && entry.cancelled !== true) {
						frontendContinueDevWithApp(request, blocks, info, entry);
						if (entry.status === "starting") {
							frontendFinishPreparation(entry, true);
						}
					}
					if (entry.setupKind !== "app") {
						frontendWriteDevState(request, info, entry);
						return;
					}
					frontendActivatePreparedDev(request, blocks, info, entry);
				} catch (e) {
					entry.status = "failed";
					entry.error = {
						message: String(e && (e.message || e) || "Automatic Svelte dev activation failed.")
					};
					frontendWriteDevState(request, info, entry);
					frontendStudioLog("[Svelte dev] Automatic activation failed: " + entry.error.message, true);
				}
			}
		}), "Flow Svelte dev activation");
		thread.setDaemon(true);
		thread.start();
		entry.activationThread = thread;
	}

	// append: a retry (frontendOnlineRetryArgs) adds to the log of the first attempt
	function frontendStartDependencyPreparation(entry, args, cwd, envValues, setupRoot, fingerprint, kind, append) {
		var setupLogFile = new File(entry.generatedRoot || String(setupRoot.getAbsolutePath()), kind + "-install.log");
		setupLogFile.getParentFile().mkdirs();
		entry.setupLogFile = String(setupLogFile.getAbsolutePath());
		entry.setupRoot = setupRoot;
		entry.setupFingerprint = fingerprint;
		entry.setupKind = kind;
		entry.setupStart = { args: args, cwd: cwd, envValues: envValues, setupRoot: setupRoot, fingerprint: fingerprint, kind: kind };
		if (append !== true) {
			entry.setupRetried = false;
		}
		var pb = new Packages.java.lang.ProcessBuilder(javaStringList(args));
		pb.directory(cwd);
		pb.redirectErrorStream(true);
		pb.redirectOutput(append === true ? Packages.java.lang.ProcessBuilder.Redirect.appendTo(setupLogFile) : setupLogFile);
		var env = pb.environment();
		env.remove("npm_config_prefix");
		env.remove("NPM_CONFIG_PREFIX");
		Object.keys(envValues || {}).forEach(function (name) {
			env.put(String(name), String(envValues[name]));
		});
		frontendStudioLog("[Svelte frontbuilder] > " + args.join(" "));
		entry.setupProcess = pb.start();
		entry.pid = Number(entry.setupProcess.pid());
		entry.status = "starting";
	}

	function frontendPrepareGeneratedApp(request, blocks, info, entry, npm, resourceRoot, projectRoot, generatedRoot, envValues) {
		var generated = frontendRunAction(request, blocks, "generate");
		if (generated.ok === false) {
			entry.status = "failed";
			entry.error = generated.error || {
				message: generated.message || "Unable to generate the initial Svelte application.",
				details: generated.details || {}
			};
			return;
		}
		var fingerprint = frontendDependencyFingerprint(generatedRoot, npm);
		if (frontendDependencyInstallReusable(generatedRoot, fingerprint, "app")) {
			entry.status = "prepared";
			entry.setupKind = "app";
			frontendStudioLog("[Svelte dev] Reusing installed app dependencies; automatic Vite startup is ready.");
			return;
		}
		// the installations of the application run one at a time
		var projectLock = frontendProjectActionLock(request);
		var appModules = null;
		var restored = false;
		projectLock.lock();
		try {
			appModules = frontendSharedAppModules(resourceRoot, generatedRoot, npm);
			restored = !!appModules && frontendRestoreSharedAppModules(generatedRoot, appModules.store, appModules.key);
			if (restored) {
				writeFrontendDependencyInstallStamp(generatedRoot, frontendDependencyFingerprint(generatedRoot, npm), "app");
			} else if (appModules && frontendSeedSharedAppModules(generatedRoot, appModules.store, appModules.profile)) {
				frontendStudioLog("[Svelte dev] App dependencies started from an application with close dependencies; npm installs the difference.");
			}
		} finally {
			projectLock.unlock();
		}
		if (restored) {
			entry.status = "prepared";
			entry.setupKind = "app";
			frontendStudioLog("[Svelte dev] App dependencies copied from an application with the same dependencies; automatic Vite startup is ready.");
			return;
		}
		var args = frontendRunCommandFor(
			"installApp",
			npm,
			resourceRoot,
			projectRoot,
			frontendProjectName(request),
			null,
			generatedRoot,
			"incremental"
		);
		frontendStartDependencyPreparation(entry, args, generatedRoot, envValues, generatedRoot, fingerprint, "app");
		entry.sharedAppModules = appModules;
		frontendStudioLog("[Svelte dev] App dependencies are being installed while authoring continues.");
	}

	function frontendStartDevBackground(request, blocks, info) {
		var key = frontendDevKey(request, info);
		var projectRoot = frontendProjectRootFile(request);
		var generatedRoot = frontendGeneratedRootFile(request, info);
		var resourceRoot = frontendSvelteResourceRoot(request);
		if (!resourceRoot || !resourceRoot.isDirectory() || !new File(resourceRoot, "package.json").isFile()) {
			return failure("frontbuilder", {
				code: "FRONTBUILDER_RESOURCE_ROOT_NOT_FOUND",
				message: "The Svelte frontbuilder resources are unavailable.",
				hint: "Load the lib_flow_frontbuilder_svelte project or fix the private frontbuilder resourceRoot configuration.",
				resourceRoot: resourceRoot ? String(resourceRoot.getAbsolutePath()) : ""
			});
		}
		var npm = frontendExecutable("npm");
		var envValues = {
			PATH: frontendExecutablePathPrefix(npm) + String(Packages.java.lang.System.getenv("PATH") || "")
		};
		var fingerprint = frontendDependencyFingerprint(resourceRoot, npm);
		var entry = {
			url: "",
			port: 0,
			pid: 0,
			projectRoot: projectRoot ? String(projectRoot.getAbsolutePath()) : "",
			generatedRoot: generatedRoot ? String(generatedRoot.getAbsolutePath()) : "",
			logFile: generatedRoot ? String(new File(generatedRoot, "vite-dev.log").getAbsolutePath()) : "",
			setupLogFile: "",
			startedAt: new Date().toISOString(),
			status: "starting",
			cancelled: false
		};
		if (frontendDependencyInstallReusable(resourceRoot, fingerprint, "builder")) {
			frontendStudioLog("[Svelte dev] Reusing installed builder dependencies.");
			try {
				frontendPrepareGeneratedApp(request, blocks, info, entry, npm, resourceRoot, projectRoot, generatedRoot, envValues);
			} catch (e) {
				entry.status = "failed";
				entry.error = { message: String(e && (e.message || e) || "Background app setup failed.") };
				frontendStudioLog("[Svelte dev] Background app setup failed: " + entry.error.message, true);
			}
		} else {
			try {
				var args = frontendRunCommandFor(
					"installBuilder",
					npm,
					resourceRoot,
					projectRoot,
					"",
					null,
					generatedRoot,
					"incremental"
				);
				frontendStartDependencyPreparation(entry, args, resourceRoot, envValues, resourceRoot, fingerprint, "builder");
			} catch (e) {
				entry.status = "failed";
				entry.error = { message: String(e && (e.message || e) || "Background builder setup failed.") };
				frontendStudioLog("[Svelte dev] Background builder setup failed: " + entry.error.message, true);
			}
		}
		runtimeState.frontendDevServers[key] = entry;
		frontendWriteDevState(request, info, entry);
		if (entry.status === "failed") return {ok: false, title: "Svelte dev mode", pending: false,
			message: "Svelte dev preparation failed: " + String(entry.error && entry.error.message || "unknown setup error"),
			error: entry.error, details: frontendDevDetails(entry)};
		frontendStartDevActivationWatcher(request, blocks, info, entry);
		var details = frontendDevDetails(entry);
		if (details.status === "failed") return {ok: false, title: "Svelte dev mode", pending: false,
			message: "Svelte dev activation failed: " + String(details.error && details.error.message || "inspect the setup log"),
			error: details.error, details: details};
		return {
			ok: true,
			title: "Svelte dev mode",
			message: details.status === "prepared"
				? "Svelte app dependencies are ready; Vite and the Studio viewer are starting automatically."
				: entry.setupKind === "app"
					? "Svelte app dependencies are being prepared; Vite and the Studio viewer will open automatically."
					: "Svelte builder dependencies are being prepared in the background.",
			pending: true,
			details: details
		};
	}

	function frontendFinishPreparation(entry, wait) {
		if (!entry || entry.status !== "starting") {
			return;
		}
		var process = entry.setupProcess;
		if (!process) {
			if (frontendProcessAlive(entry.pid)) {
				if (!wait) {
					return;
				}
				try {
					var optional = Packages.java.lang.ProcessHandle.of(Packages.java.lang.Long.valueOf(String(entry.pid)));
					if (optional && optional.isPresent()) {
						optional.get().onExit().get();
					}
				} catch (_ignorePreparationWait) {
				}
			}
			entry.status = "prepared";
			return;
		}
		try {
			if (!wait && process.isAlive()) {
				return;
			}
			var exitCode = wait ? process.waitFor() : process.exitValue();
			if (entry.cancelled === true) {
				entry.status = "stopped";
			} else if (exitCode === 0) {
				entry.setupFingerprint = frontendDependencyFingerprint(entry.setupRoot, frontendExecutable("npm"))
					|| entry.setupFingerprint;
				writeFrontendDependencyInstallStamp(entry.setupRoot, entry.setupFingerprint, entry.setupKind || "builder");
				if (entry.setupKind !== "app") {
					runtimeState.frontendDependencyFingerprints = {};
				}
				var appModules = entry.setupKind === "app" ? entry.sharedAppModules : null;
				if (appModules) {
					// before Vite starts and writes in node_modules
					entry.sharedAppModules = null;
					frontendKeepSharedAppModules(entry.setupRoot, appModules.store, appModules.key, appModules.profile);
				}
				entry.status = "prepared";
				frontendStudioLog("[Svelte dev] " + (entry.setupKind === "app" ? "App" : "Builder") +
					" dependencies are ready." + (entry.setupKind === "app"
						? " Starting Vite and the Studio viewer automatically."
						: " Final application setup remains pending."));
			} else if (entry.setupStart && entry.setupRetried !== true && frontendOnlineRetryArgs(entry.setupStart.args)) {
				// see frontendOnlineRetryArgs; the log keeps the first attempt
				var start = entry.setupStart;
				entry.setupRetried = true;
				frontendStudioLog("[Svelte dev] The install failed with --prefer-offline: retrying once with --prefer-online.");
				frontendStartDependencyPreparation(entry, frontendOnlineRetryArgs(start.args), start.cwd, start.envValues,
					start.setupRoot, start.fingerprint, start.kind, true);
				frontendFinishPreparation(entry, wait);
			} else {
				entry.status = "failed";
				entry.error = {
					message: (entry.setupKind === "app" ? "App" : "Builder") +
						" dependency installation failed with exit code " + exitCode + ".",
					logTail: frontendLogTail(new File(entry.setupLogFile), 60)
				};
				frontendStudioLog("[Svelte dev] Background builder setup failed.", true);
			}
		} catch (e) {
			entry.status = "failed";
			entry.error = { message: String(e && (e.message || e) || "Frontend preparation was interrupted.") };
		}
	}

	function frontendWaitForPreparation(entry) {
		frontendFinishPreparation(entry, true);
	}

	function frontendStartDev(request, blocks) {
		var info = frontbuilderSettingsForRequest(request);
		frontendCancelProductionBuild(frontendDevKey(request, info));
		var existing = frontendDevEntry(request, info);
		if (existing && existing.status === "failed") {
			delete runtimeState.frontendDevServers[frontendDevKey(request, info)];
			frontendDeleteDevState(request, info);
			existing = null;
		}
		if (existing) {
			var details = frontendDevDetails(existing);
			if (details.status === "failed") return {ok: false, title: "Svelte dev mode", pending: false,
				message: "Svelte dev preparation failed: " + String(details.error && details.error.message || "inspect the setup log"), error: details.error, details: details};
			var starting = details.status === "starting";
			var prepared = details.status === "prepared";
			if (prepared && frontendDevWaitRequested(request)) {
				return frontendStartDevNow(request, blocks, info);
			}
			return {
				ok: true,
				title: "Svelte dev mode",
				message: starting
					? "Svelte " + (existing.setupKind === "app" ? "app" : "builder") + " dependencies are still being prepared."
					: prepared
						? "Svelte app dependencies are ready; call dev.sync after authoring."
						: "Svelte dev mode is already running.",
				pending: starting || prepared,
				openUrl: starting || prepared ? "" : existing.url,
				browser: starting || prepared ? null : frontendStudioBrowser(request, existing.url, "Svelte dev mode", "frontbuilder.svelte.dev"),
				details: details
			};
		}
		if (!frontendDevWaitRequested(request)) {
			return frontendStartDevBackground(request, blocks, info);
		}
		return frontendStartDevNow(request, blocks, info);
	}

	function frontendDestroyJavaProcess(process) {
		if (!process) {
			return;
		}
		try {
			var descendants = process.descendants().iterator();
			while (descendants.hasNext()) {
				descendants.next().destroyForcibly();
			}
		} catch (_ignoreDevDescendants) {
		}
		try {
			process.destroyForcibly();
		} catch (_ignoreDevProcessForce) {
			try {
				process.destroy();
			} catch (_ignoreDevProcess) {
			}
		}
	}

	function frontendDestroyProcessHandle(pid) {
		if (!pid) {
			return;
		}
		try {
			var optional = Packages.java.lang.ProcessHandle.of(Packages.java.lang.Long.valueOf(String(pid)));
			if (!optional || !optional.isPresent()) {
				return;
			}
			var handle = optional.get();
			var descendants = handle.descendants().iterator();
			while (descendants.hasNext()) {
				descendants.next().destroyForcibly();
			}
			handle.destroyForcibly();
		} catch (_ignoreDevHandle) {
		}
	}

	function frontendDestroyDevProcess(entry, reason) {
		if (!entry) {
			return;
		}
		entry.cancelled = true;
		entry.stopReason = String(reason || entry.stopReason || "manual");
		frontendUnregisterDevProxy(entry);
		var listenerPid = frontendPidForPort(entry.port);
		frontendDestroyJavaProcess(entry.setupProcess);
		frontendDestroyJavaProcess(entry.process);
		frontendDestroyProcessHandle(listenerPid);
		if (Number(entry.pid || 0) !== Number(listenerPid || 0)) {
			frontendDestroyProcessHandle(entry.pid);
		}
	}

	function frontendRestartDev(request, blocks, info, entry) {
		var key = frontendDevKey(request, info);
		var restartCount = Number(entry && entry.restartCount || 0) + 1;
		var previousPid = Number(entry && entry.pid || 0);
		var reusableTicket = String(entry && entry.proxyKey || "");
		frontendDestroyDevProcess(entry, "dependencies-changed");
		var launched = frontendLaunchVite(request, info, reusableTicket);
		if (launched.ok === false) {
			delete runtimeState.frontendDevServers[key];
			frontendDeleteDevState(request, info);
			return launched;
		}
		var active = launched.entry;
		active.restartCount = restartCount;
		active.previousPid = previousPid;
		runtimeState.frontendDevServers[key] = active;
		frontendWriteDevState(request, info, active);
		frontendStartDevExitWatcher(request, info, active);
		frontendStartDevIdleWatcher(request, blocks, info, active);
		var browser = frontendStudioBrowser(request, active.url, "Svelte dev mode", "frontbuilder.svelte.dev");
		frontendNotifyStudioBrowser(request, browser);
		return {
			ok: true,
			entry: active,
			browser: browser
		};
	}

	function frontendScheduleProductionBuild(request, blocks, reason) {
		var lifecycle = frontendProductionLifecycle();
		if (!lifecycle.shouldBuild(reason)) {
			return { scheduled: false, reason: String(reason || ""), cause: "build-reason" };
		}
		var info = frontbuilderSettingsForRequest(request);
		var key = frontendDevKey(request, info);
		var state = frontendObserveProductionState(request, info);
		if (!state.dirty) {
			return { scheduled: false, reason: String(reason || ""), cause: "already-current", state: state };
		}
		if (runtimeState.frontendProductionBuilds[key]) {
			return { scheduled: false, reason: String(reason || ""), cause: "single-flight", state: state };
		}
		state = lifecycle.requested(state, reason, new Date().toISOString());
		frontendWriteProductionState(request, info, state);
		// Request objects belong to the request Rhino scope. Keep only JSON data
		// before crossing into the daemon thread so project/model resolution stays
		// valid after the HTTP request has completed.
		var stableRequest = JSON.parse(JSON.stringify(request || {}));
		stableRequest.engineSource = JSON.stringify(projectEngineDefinitionForRequest(request));
		var Runnable = Packages.java.lang.Runnable;
		var Thread = Packages.java.lang.Thread;
		var cancel = new Packages.java.util.concurrent.ConcurrentHashMap();
		cancel.put("cancelled", new Packages.java.util.concurrent.atomic.AtomicBoolean(false));
		cancel.put("processes", new Packages.java.util.concurrent.CopyOnWriteArrayList());
		frontendProductionBuildCancels().put(String(key), cancel);
		var productionLog = frontendLog(key);
		var thread = new Thread(new JavaAdapter(Runnable, {
			run: function () {
				var startedAt = JavaSystem.nanoTime();
				frontendCurrentLog.set(productionLog);
				frontendCancellableBuild.set(cancel);
				frontendProductionBuildLock.lock();
				try {
					var stableInfo = frontbuilderSettingsForRequest(stableRequest);
					var activeState = lifecycle.started(frontendReadProductionState(stableRequest, stableInfo), new Date().toISOString());
					frontendWriteProductionState(stableRequest, stableInfo, activeState);
					stableRequest.productionBuildFingerprint = activeState.currentFingerprint;
					frontendStudioLog("[Svelte production] Building the dirty application in background (" + reason + ").");
					var built = cancel.get("cancelled").get() ? null : frontendRunAction(stableRequest, blocks, "build");
					if (cancel.get("cancelled").get()) {
						frontendWriteProductionState(stableRequest, stableInfo,
							lifecycle.cancelled(frontendReadProductionState(stableRequest, stableInfo), new Date().toISOString()));
						frontendStudioLog("[Svelte production] Build cancelled; the previous production output was preserved.");
					} else if (built.ok === false) {
						var failed = lifecycle.failed(
							frontendReadProductionState(stableRequest, stableInfo),
							built.details && built.details.steps && built.details.steps.length
								? built.details.steps[built.details.steps.length - 1].stdout || built.message
								: built.message || "Svelte production build failed.",
							new Date().toISOString(),
							frontendDurationMs(startedAt)
						);
						frontendWriteProductionState(stableRequest, stableInfo, failed);
						frontendStudioLog("[Svelte production] Build failed; the previous production output was preserved.", true);
					} else {
						frontendStudioLog("[Svelte production] Production output published in " + frontendDurationMs(startedAt) + " ms.");
					}
				} catch (e) {
					var failedState = lifecycle.failed(
						frontendReadProductionState(stableRequest, stableInfo),
						String(e && (e.message || e) || "Svelte production build failed."),
						new Date().toISOString(),
						frontendDurationMs(startedAt)
					);
					frontendWriteProductionState(stableRequest, stableInfo, failedState);
					frontendStudioLog("[Svelte production] Build failed; the previous production output was preserved: " + failedState.failure, true);
				} finally {
					frontendProductionBuildLock.unlock();
					frontendCancellableBuild.remove();
					frontendCurrentLog.remove();
					frontendProductionBuildCancels().remove(String(key), cancel);
					delete runtimeState.frontendProductionBuilds[key];
				}
			}
		}), "Flow Svelte production build");
		thread.setDaemon(true);
		runtimeState.frontendProductionBuilds[key] = thread;
		thread.start();
		return { scheduled: true, reason: String(reason || ""), state: state };
	}

	function frontendStopDev(request, blocks) {
		var info = frontbuilderSettingsForRequest(request);
		var key = frontendDevKey(request, info);
		var entry = frontendDevEntry(request, info);
		if (!entry) {
			return {
				ok: true,
				title: "Svelte dev mode",
				message: "Svelte dev mode is not running.",
				details: frontendLastDevDetails(request, info)
			};
		}
		frontendDestroyDevProcess(entry, "manual");
		delete runtimeState.frontendDevServers[key];
		frontendFinalizeDevState(request, info, entry, "stopped", "manual");
		frontendDeleteDevViewers(request, info);
		var production = frontendScheduleProductionBuild(request, blocks, "manual");
		return {
			ok: true,
			title: "Svelte dev mode",
			message: "Svelte dev mode stopped.",
			details: Object.assign(frontendDevDetails(entry), { production: production })
		};
	}

	// @param settleMs how long a module may keep failing after a change Vite has still to notice (0: probed once)
	function frontendSmokeDevRoutes(request, info, entry, settleMs) {
		var root = frontendGeneratedRootFile(request, info), routes = ["/"];
		// A page answers 200 with its HTML shell (ssr is off) even when the browser then fails to load its modules: Vite
		// transforms a module when it is requested, and answers 500 when that fails. The module of the root layout, which
		// every page loads, is requested as the browser does.
		var modules = ["src/routes/+layout.ts", "src/routes/+layout.svelte"].filter(function (path) {
			return root && new File(root, path).isFile();
		}).slice(0, 1);
		var routesRoot = root ? new File(root, "src/routes") : null;
		function scan(folder, path) {
			if (!folder || !folder.isDirectory() || routes.length >= 50) return;
			var files = folder.listFiles();
			for (var i = 0; files && i < files.length && routes.length < 50; i++) {
				var file = files[i], name = String(file.getName());
				if (file.isDirectory()) scan(file, path + (/^\(.*\)$/.test(name) ? "" : name + "/"));
				else if (name === "+page.svelte" && routes.indexOf(path) < 0) routes.push(path);
			}
		}
		scan(routesRoot, "/");
		var base = frontendDevHealthUrl(entry).replace(/\/?$/, "/");
		var smoke = loadEngineModule("frontend-dev-smoke.js").check(routes, {
			now: function () { return Number(JavaSystem.currentTimeMillis()); },
			sleep: function (ms) { Packages.java.lang.Thread.sleep(ms); },
			settleMs: Number(settleMs || 0),
			logTail: function () { return frontendLogTail(new File(String(entry.logFile || "")), 60); },
			probe: function (route, timeout) {
				var connection = new Packages.java.net.URL(base + route.replace(/^\//, "")).openConnection();
				try {
					connection.setConnectTimeout(timeout); connection.setReadTimeout(timeout);
					connection.setUseCaches(false); connection.setInstanceFollowRedirects(false);
					var status = Number(connection.getResponseCode());
					// the error page of Vite carries the message of the error
					var stream = status < 200 || status >= 400 ? connection.getErrorStream() : connection.getInputStream();
					if (!stream) return {status: status, html: ""};
					var reader = new Packages.java.io.BufferedReader(new Packages.java.io.InputStreamReader(stream, "UTF-8"));
					var html = "", line;
					try {
						while (html.length < 65536 && (line = reader.readLine()) !== null) html += String(line) + "\n";
					} finally { reader.close(); }
					return {status: status, html: html};
				} finally { connection.disconnect(); }
			}
		}, modules);
		if (routes.length >= 50) { smoke.complete = false; smoke.discoveryLimited = true; }
		return smoke;
	}

	function frontendSyncDev(request, blocks) {
		// The routes that failed the smoke check, each with its HTTP status (or no answer) and the reason the check gave:
		// "A generated route failed its HTTP smoke check" named neither, and a client reading only the text of the error
		// did not know which page to fix (L28F, 21/11).
		function failedRoutes(smoke) {
			var failed = (smoke && smoke.routes || []).filter(function (item) { return item && item.status === "failed"; });
			var named = failed.slice(0, 5).map(function (item) {
				var why = [item.httpStatus !== undefined && item.httpStatus !== null ? "HTTP " + item.httpStatus : "no HTTP answer"];
				if (item.message) why.push(String(item.message).replace(/\.$/, ""));
				return String(item.route) + " (" + why.join(": ") + ")";
			});
			return {count: failed.length, text: named.join(", ") + (failed.length > named.length ? " and " + (failed.length - named.length) + " more in smoke.routes" : "")};
		}
		var info = frontbuilderSettingsForRequest(request);
		var entry = frontendDevEntry(request, info);
		if (!entry) {
			var sourcePath = String((request.action && request.action.payload && request.action.payload.sourcePath) || request.sourcePath || request.sourceFile || "");
			var lastDetails = frontendLastDevDetails(request, info);
			return {
				ok: true,
				title: "Svelte dev mode",
				message: "Svelte dev mode is not running; generated source was not updated.",
				generated: false,
				status: String(lastDetails && lastDetails.status || "stopped"),
				stopReason: String(lastDetails && lastDetails.stopReason || "not-started"),
				next: "dev.ensure(wait:true)",
				details: {
					sourcePath: sourcePath,
					draftCount: frontendDraftCount(request),
					lastDev: lastDetails
				}
			};
		}
		if (entry.status === "starting" || entry.status === "prepared") {
			var payload = request.action && request.action.payload || {};
			var waitMs = Number(payload.timeoutMs || request.timeoutMs || 120000);
			waitMs = isFinite(waitMs) && waitMs > 0 ? Math.min(120000, waitMs) : 120000;
			var deadline = JavaSystem.currentTimeMillis() + waitMs;
			while (frontendDevWaitRequested(request) && entry &&
					(entry.status === "starting" || entry.status === "prepared" && entry.activationStarted === true)
					&& JavaSystem.currentTimeMillis() < deadline) {
				Packages.java.lang.Thread.sleep(50);
				entry = frontendDevEntry(request, info);
			}
			if (!entry) return frontendSyncDev(request, blocks);
			if (entry.status === "starting" || entry.status === "prepared" && entry.activationStarted === true) {
				var timedOut = frontendDevWaitRequested(request);
				return { ok: !timedOut, status: entry.status, pending: true, generated: false,
					message: timedOut ? "Svelte dev readiness deadline reached." : "Svelte dev mode is preparing.",
					next: "dev.ensure(wait:true)",
					error: timedOut ? { code: "FRONTEND_DEV_READY_TIMEOUT", message: "Dev server is still preparing after " + waitMs + " ms." } : undefined,
					details: frontendDevDetails(entry) };
			}
		}
		if (entry.status === "failed") {
			return {
				ok: false,
				title: "Svelte dev mode",
				message: "Svelte dev mode failed to start: " + String(entry.error && entry.error.message || "inspect details and vite-dev.log"),
				error: entry.error || {code: "FRONTEND_DEV_START_FAILED", message: "Inspect the dev setup log."},
				generated: false,
				details: frontendDevDetails(entry)
			};
		}
		if (entry.status === "prepared") {
			if (entry.activationStarted === true) return frontendSyncDev(request, blocks);
			entry.activationStarted = true;
			var started = frontendStartDevNow(request, blocks, info);
			if (started.ok === false) {
				entry.activationStarted = false;
			}
			started.generated = started.ok !== false;
			started.message = started.ok === false
				? "Svelte dev mode failed to start after builder preparation."
				: "Svelte dev mode started from the final authored source.";
			return started;
		}
		var generatedRoot = entry.generatedRoot
			? new File(String(entry.generatedRoot))
			: frontendGeneratedRootFile(request, info);
		var npm = frontendExecutable("npm");
		var previousManifestFingerprint = entry.dependencyManifestFingerprint
			|| frontendDependencyManifestFingerprint(generatedRoot, npm);
		var generated = frontendRunAction(request, blocks, "install");
		var dependenciesInstalled = generated.ok !== false
			&& frontendActionStepPerformed(generated, "installApp");
		var currentManifestFingerprint = frontendDependencyManifestFingerprint(generatedRoot, npm);
		var dependenciesChanged = frontendDevRestartRequired(
			dependenciesInstalled,
			previousManifestFingerprint,
			currentManifestFingerprint
		);
		if (dependenciesChanged) {
			var restarted = frontendRestartDev(request, blocks, info, entry);
			if (restarted.ok === false) {
				restarted.title = "Svelte dev mode";
				restarted.generated = true;
				restarted.message = "Svelte dependencies were installed, but dev mode failed to restart.";
				return restarted;
			}
			entry = restarted.entry;
			generated.openUrl = entry.url;
			generated.browser = restarted.browser;
		} else if (generated.ok !== false) {
			entry.dependencyFingerprint = frontendDependencyFingerprint(generatedRoot, npm);
			entry.dependencyManifestFingerprint = currentManifestFingerprint;
			frontendWriteDevState(request, info, entry);
		}
		if (generated.ok !== false) {
			var browser = generated.browser
				|| frontendStudioBrowser(request, entry.url, "Svelte dev mode", "frontbuilder.svelte.dev");
			generated.openUrl = entry.url;
			generated.browser = browser;
			if (!dependenciesChanged) {
				frontendNotifyStudioBrowser(request, browser);
			}
		}
		// a restarted Vite was prepared before its start (frontendLaunchVite)
		var tsconfig = generated.ok !== false && !dependenciesChanged ? frontendRestoreDevTsconfig(generatedRoot) : null;
		if (tsconfig && !tsconfig.ok) {
			generated.ok = false;
			generated.error = {code: "FRONTBUILDER_DEV_TSCONFIG_MISSING", message: tsconfig.message,
				details: {generatedRoot: String(generatedRoot.getAbsolutePath())},
				hint: "The dev server cannot transform the modules of the application: call dev.stop, then dev.ensure, then dev.sync again."};
		} else if (tsconfig) {
			generated.tsconfigRestored = {durationMs: tsconfig.durationMs};
		}
		if (generated.ok !== false) {
			generated.smoke = frontendSmokeDevRoutes(request, info, entry, tsconfig ? 2000 : 0);
			var brokenModule = (generated.smoke.modules || []).filter(function (item) { return item.status === "failed"; })[0];
			var silentModule = (generated.smoke.modules || []).filter(function (item) { return item.status === "unreachable"; })[0];
			if (silentModule && !brokenModule) {
				// No answer at all is not a transform failure: Vite was still restarting (a regenerated vite.config.ts).
				generated.ok = false;
				generated.error = {code: "FRONTEND_DEV_UNREACHABLE",
					message: "The dev server did not answer within 8 s: it may still be restarting after a configuration change.",
					details: generated.smoke,
					hint: "Call dev.sync again; if the dev server still does not answer, call dev.ensure, then dev.sync."};
			} else if (brokenModule) {
				generated.ok = false;
				generated.error = {code: "FRONTEND_DEV_MODULE_FAILED",
					message: "The dev server failed to transform " + brokenModule.module + ", which every page loads: the pages show the Vite error overlay.",
					details: generated.smoke,
					hint: "Read smoke.modules and smoke.logTail. A [TSCONFIG_ERROR] comes from the dev server, not from the page: call dev.stop, then dev.ensure, then dev.sync again."};
			} else if (!generated.smoke.ok) {
				var failing = failedRoutes(generated.smoke);
				generated.ok = false;
				generated.error = {code: "FRONTEND_DEV_ROUTE_FAILED",
					message: failing.count > 1 ? "Generated routes failed their HTTP smoke check: " + failing.text + "."
						: failing.count ? "The generated route " + failing.text + " failed its HTTP smoke check."
						: "A generated route failed its HTTP smoke check.",
					details: generated.smoke, hint: "Fix the page of each failed route using smoke.logTail, then call dev.sync again."};
			}
		}
		generated.title = "Svelte dev mode";
		generated.generated = generated.ok !== false;
		generated.dev = frontendDevDetails(entry);
		generated.dependenciesInstalled = dependenciesInstalled;
		generated.dependenciesChanged = dependenciesChanged;
		generated.message = generated.ok === false
			? generated.error && generated.error.code === "FRONTEND_DEV_MODULE_FAILED" ? "Svelte sources generated, but the dev server failed to transform the root layout. Read smoke.modules and smoke.logTail."
				: generated.error && generated.error.code === "FRONTEND_DEV_UNREACHABLE" ? "Svelte sources generated, but the dev server did not answer yet: call dev.sync again."
				: generated.smoke && !generated.smoke.ok ? "Svelte sources generated, but the HTTP smoke check failed" + (failedRoutes(generated.smoke).count ? " on " + failedRoutes(generated.smoke).text : "") + ". Read smoke.routes and smoke.logTail."
				: generated.error && generated.error.code === "FRONTBUILDER_DEV_TSCONFIG_MISSING" ? "Svelte sources generated, but node_modules/$app/tsconfig.json could not be written back." : "Svelte dev source update failed."
			: dependenciesChanged
				? "Svelte dev source updated; dependencies installed and dev mode restarted."
				: dependenciesInstalled
					? "Svelte dev source updated; dependency metadata refreshed without restarting dev mode."
				: "Svelte dev source updated.";
		return generated;
	}

	function frontendOpenDev(request) {
		var info = frontbuilderSettingsForRequest(request);
		var entry = frontendDevEntry(request, info);
		if (!entry) {
			return {
				ok: false,
				title: "Svelte dev mode",
				message: "Svelte dev mode is not running.",
				details: frontendLastDevDetails(request, info)
			};
		}
		if (entry.status === "starting") {
			return {
				ok: true,
				title: "Svelte dev mode",
				message: "Svelte dev mode is still starting.",
				pending: true,
				details: frontendDevDetails(entry)
			};
		}
		if (entry.status === "prepared") {
			return {
				ok: true,
				title: "Svelte dev mode",
				message: "Svelte builder dependencies are ready; call dev.sync to generate and open the final application.",
				pending: true,
				details: frontendDevDetails(entry)
			};
		}
		if (entry.status === "failed") {
			return {
				ok: false,
				title: "Svelte dev mode",
				message: "Svelte dev mode failed to start.",
				details: frontendDevDetails(entry)
			};
		}
		var browser = frontendStudioBrowser(request, entry.url, "Svelte dev mode", "frontbuilder.svelte.dev");
		frontendNotifyStudioBrowser(request, browser);
		var browserControl = frontendBrowserControlState(request, browser, 3000);
		return {
			ok: true,
			title: "Svelte dev mode",
			message: "Opening Svelte dev mode.",
			openUrl: entry.url,
			browser: browser,
			browserDebugPortRequested: browserControl.browserDebugPortRequested,
			browserDebugPortMatched: browserControl.browserDebugPortMatched,
			browserControlReady: browserControl.browserControlReady,
			browserDebugUrl: browserControl.browserDebugUrl,
			details: frontendDevDetails(entry)
		};
	}

	/**
	 * Whether the production output holds a completed build, marked in its env.json at publication.
	 */
	// After the generation of a build, the calls of the whole application (backendCalls of src/lib/projectConfig.ts in
	// the generated project) that reach a private Flow: a browser is refused. Said in the build log and its steps; the
	// frontbuilder setting refusePrivateCalls: true stops the build (off by default). null when none or unreadable; its own failure never fails a build.
	function frontendPrivateCallsStep(generatedRoot, request, info) {
		try {
			return frontendPrivateCallsStepUnchecked(generatedRoot, request, info);
		} catch (advisory) {
			return null;
		}
	}

	function frontendPrivateCallsStepUnchecked(generatedRoot, request, info) {
		var startedAt = JavaSystem.nanoTime();
		var calls = [];
		try {
			var file = new File(generatedRoot, "src/lib/projectConfig.ts");
			var text = file.isFile() ? String(FileUtils.readFileToString(file, "UTF-8")) : "";
			var match = /export const backendCalls = ([\s\S]*?) satisfies /.exec(text);
			var declared = match ? JSON.parse(match[1]) : {};
			Object.keys(declared || {}).forEach(function (id) {
				calls.push(declared[id]);
			});
		} catch (unreadable) {
			return null;
		}
		var diagnostics = flowTreeService().frontendPrivateCallDiagnostics(calls, request, "", flowTreeServiceEnv());
		if (!diagnostics.length) {
			return null;
		}
		var refuse = !!(info && info.settings && info.settings.refusePrivateCalls === true);
		var message = "The application calls private Flows, refused to a browser: " + diagnostics.map(function (diagnostic) {
			return diagnostic.requestable;
		}).join(", ") + ". Declare accessibility: \"public\" or \"hidden\" in their _flow header" +
			(refuse ? " (refusePrivateCalls: the build stops)." : ".");
		frontendStudioLog("[Svelte frontbuilder] " + message, true);
		return {
			action: "privateCalls",
			command: "",
			cwd: String(generatedRoot.getAbsolutePath()),
			exitCode: refuse ? 1 : 0,
			stdout: message,
			stderr: "",
			ok: !refuse,
			skipped: false,
			code: "FRONTEND_CALLS_PRIVATE_FLOW",
			diagnostics: diagnostics,
			durationMs: frontendDurationMs(startedAt)
		};
	}

	// The private requestables the application of a builder calls, with the sources that call them, as the check of its
	// model says them from its sources, before any generation: declarations are read, nothing runs. null when the check
	// cannot run, as on a model that does not parse: the menu still answers.
	function frontendBuilderPrivateCalls(request, info) {
		try {
			return withProjectDir(request.projectDir, function () {
				return flowTreeService().frontendPrivateCalls(request, info.settings, flowTreeServiceEnv());
			});
		} catch (unchecked) {
			return null;
		}
	}

	function frontendBuildOutputBuilt(projectRoot, buildOutput) {
		if (!projectRoot) {
			return false;
		}
		var output = fileForProjectPath(projectRoot, String(buildOutput || "DisplayObjects/mobile").replace(/^\/+/, ""));
		try {
			return Object.prototype.hasOwnProperty.call(
				JSON.parse(String(FileUtils.readFileToString(new File(output, "env.json"), "UTF-8"))),
				"appGenerationTime");
		} catch (e) {
			return false;
		}
	}

	function frontendBuilderCommands(info, available, dev) {
		// a long command that needs no authoring state: the Convertigo bridge runs it out of the authoring lock, on
		// another runtime, instead of holding the frontend authoring of every project during the whole build
		function background(item) {
			item.authoring = false;
			return item;
		}
		function command(suffix, label, description, group, enabled) {
			return contextMenuItem("frontbuilder.svelte." + suffix, label, description, group,
				{ builder: info.name }, "", "", available && enabled !== false);
		}
		return {
			serve: command("dev.start", "Start dev mode",
				"Generate the Svelte project, install app dependencies and start Vite dev server.", "Svelte dev", !dev),
			stop: command("dev.stop", "Stop dev mode",
				"Stop the Vite dev server started for this frontend.", "Svelte dev", !!dev),
			open: command("dev.open", "Open dev mode",
				"Open the running Vite dev server in a Studio browser.", "Svelte dev", !!dev),
			generate: command("generate", "Update generated source",
				"Regenerate the Svelte sources under the project private directory.", "Svelte build"),
			build: background(command("build", "Build prod",
				"Generate and build production assets under DisplayObjects/mobile, also while Dev runs (the viewer keeps serving).", "Svelte build")),
			built: command("openBuilt", "Open built prod",
				"Open the built production frontend in a Studio browser.", "Svelte build")
		};
	}

	function frontendStudioBuilders(request) {
		// The host consumes semantic commands; provider action ids stay opaque.
		var root = request.root || {};
		var target = request.targetObject || {};
		if (root.kind !== "engine" && target.kind !== "engine") {
			return [];
		}
		var targetId = String(root.qname || target.qname || "");
		if (!targetId) {
			return [];
		}
		// the menu of a builder tells the private calls of the applications: it is asked again each time, where the one of
		// the engine may be kept with its sources; the one of a node below, asked at each selection, does not pay the check
		var checked = target.kind === "frontendBuilder";
		return frontendCatalogService().frontbuilderSettings(projectEngineDefinitionForRequest(request).config || {})
			.map(function (info) {
				var selected = Object.assign({}, request, {
					targetObject: root.kind === "engine" ? root : target,
					sourcePath: "", sourceFile: "",
					action: { payload: { builder: info.name } }
				});
				var model = frontendModelPath(selected, info);
				var available = !!model && sourceView(selected).isFile(model);
				var dev = frontendDevEntry(selected, info);
				var built = frontendBuildOutputBuilt(frontendProjectRootFile(selected), (info.settings || {}).buildOutput);
				var state = {
					serving: !!dev,
					built: built,
					// the addresses to share (the QR code of the Studio): the development server through the gateway,
					// and the production application; the Studio rebases their path on its own origin
					url: dev && dev.status === "running" ? String(dev.url || "") : "",
					productionUrl: built ? String(frontendBuiltUrl(selected) || "") : ""
				};
				// the preview of the Studio answers with the session of the Studio: it tells which calls a browser is refused
				var privateCalls = checked && available ? frontendBuilderPrivateCalls(selected, info) : null;
				if (privateCalls) {
					state.privateCalls = privateCalls;
				}
				return {
					id: info.name,
					label: info.name,
					target: targetId,
					available: available,
					state: state,
					commands: frontendBuilderCommands(info, available, dev)
				};
			});
	}

	function contextMenuRequest(request, blocks) {
		var target = request.targetObject || {};
		var targetKind = String(target.kind || "");
		var targetType = String(target.type || "");
		var hasFlow = String(request.flowName || "").trim() !== "";
		var isFlowSchemaTarget = hasFlow && (targetKind === "flow" || targetKind === "folder" && targetType === "flow");
		var items = [];
		var toggle = contextNodeToggle(target);
		if (toggle) {
			items.push(contextMenuItem(
				toggle.enabled ? "flow.node.disable" : "flow.node.enable",
				toggle.enabled ? "Disable" : "Enable",
				toggle.enabled ? "Skip this Flow node as if it was absent." : "Restore this Flow node.",
				"",
				{ mutation: toggle.mutation },
				"",
				"",
				true,
				"root"
			));
		}
		if (isFlowStepTarget(request)) {
			items.push(contextMenuItem("object.moveUp", "Move up", "Move this object before the previous one.", "Object",
				{}, "", "mdi:arrow-up-bold-outline"));
			items.push(contextMenuItem("object.moveDown", "Move down", "Move this object after the next one.", "Object",
				{}, "", "mdi:arrow-down-bold-outline"));
		}
		if (entityFieldTarget(request)) {
			items.push(contextMenuItem(ADD_FIELD_LIKE, "Add to the Flows and pages like…", "Shows the lines that add this field to the Flows and the pages, beside another field of its entity.", "Object",
				{}, "", "mdi:table-column-plus-after"));
		}
		if (isFlowSchemaTarget) {
			var output = outputSchemaRequest(Object.assign({}, request, {
				source: "effective",
				detail: "full"
			}), blocks);
			var learned = output.sources && output.sources.learned && output.sources.learned.available === true;
			if (learned) {
				items.push(contextMenuItem("flow.outputSchema.resetLearned", "Reset learned output schema",
					"Deletes learned Flow result schemas without touching declared _flow.outputs.", "", {
						action: "reset"
					}, "Delete learned Flow result schemas for this Flow?", "/com/twinsoft/convertigo/beans/flow/images/flowvirtualobject_color_16x16.png"));
			}
		}
		if (isFrontendTarget(request)) {
			var info = frontbuilderSettingsForRequest(request);
			var modelPath = frontendModelPath(request, info);
			var hasModel = modelPath && sourceView(request).isFile(modelPath);
			var dev = frontendDevEntry(request, info);
			if (hasModel) {
				var commands = frontendBuilderCommands(info, hasModel, dev);
				["serve", "stop", "open", "generate", "build", "built"].forEach(function (key) {
					items.push(commands[key]);
				});
			}
		}
		return {
			ok: true,
			protocol: "flow.studio.menu.v1",
			label: "Flow",
			items: items,
			builders: frontendStudioBuilders(request)
		};
	}

	function contextMenuItem(id, label, description, group, payload, confirm, icon, enabled, placement) {
		return {
			id: id,
			label: label,
			description: description,
			group: group,
			enabled: enabled !== false,
			payload: payload || {},
			confirm: confirm || "",
			icon: icon || "",
			placement: placement || ""
		};
	}

	function isFlowStepTarget(request) {
		var target = request.targetObject || {};
		return String(request.flowName || "").trim() !== "" && target.kind === "node" && /\]$/.test(String(target.path || ""));
	}

	var ADD_FIELD_LIKE = "entity.field.addLike";
	// { entity, field } of a field of the data model that can be changed, else null
	function entityFieldTarget(request) {
		var target = request.targetObject || {}, parts = String(target.path || "").split(".");
		return target.kind === "entityField" && parts.length === 4 && target.info && target.info.renameMutation ? { entity: parts[1], field: parts[3], path: String(target.path) } : null;
	}

	function contextNodeToggle(target) {
		var kind = String(target && target.kind || "");
		var definition = target && target.definition && typeof target.definition === "object" ? target.definition : {};
		var info = target && target.info && typeof target.info === "object" ? target.info : {};
		var mutationPath = String(info.sourceMutationPath || definition.sourceMutationPath || "");
		var writable = info.sourceWritable !== undefined ? info.sourceWritable : definition.sourceWritable;
		var backendNode = kind === "node";
		var frontendNode = kind.indexOf("frontend") === 0
			&& kind !== "frontendBuilder"
			&& kind !== "frontendSource"
			&& kind !== "frontendRoutes"
			&& kind !== "frontendPage"
			&& kind !== "frontendLayout"
			&& kind !== "frontendStructure"
			&& kind !== "frontendSlot"
			&& kind !== "frontendEvents"
			&& kind !== "frontendActionVariables"
			&& kind !== "frontendColumns"
			&& kind !== "frontendDataBindings"
			&& kind !== "frontendComponent"
			&& writable !== false
			&& mutationPath.indexOf("frontAst.") === 0;
		if (!backendNode && !frontendNode) {
			return null;
		}
		// Frontend projections expose the effective disabled state through info,
		// while backend Flow nodes keep it on the definition. Treat either shape
		// as authoritative so the next menu action always offers the inverse.
		var disabled = definition.disabled === true || info.disabled === true;
		var mutation = {
			op: "setEnabled",
			enabled: disabled
		};
		if (mutationPath) {
			mutation.path = mutationPath;
		} else {
			var nodeId = String(definition.id || target.nodeId || "");
			if (!nodeId) {
				return null;
			}
			mutation.nodeId = nodeId;
		}
		return {
			enabled: !disabled,
			mutation: mutation
		};
	}

	function contextActionRequest(request, blocks) {
		var action = request.action || {};
		var id = String(action.id || request.actionId || "");
		var payload = action.payload || {};
		if (id.indexOf("frontbuilder.svelte.") === 0 && !frontendCurrentLog.get()) {
			if (id === "frontbuilder.svelte.logs") {
				return frontendLogsRequest(request);
			}
			var logKey = frontendLogKey(request);
			if (logKey) {
				var projectLog = frontendLog(logKey);
				frontendLogAppend(projectLog, "--- " + new Date().toISOString().substring(11, 19) + " "
					+ (action.label || id.substring("frontbuilder.svelte.".length)));
				return withFrontendLog(projectLog, function () {
					return contextActionRequest(request, blocks);
				});
			}
		}
		if (id === "flow.node.disable" || id === "flow.node.enable") {
			var mutation = payload.mutation || {};
			if (String(mutation.op || "") !== "setEnabled") {
				return failure("contextAction", {
					code: "INVALID_CONTEXT_ACTION",
					message: "Flow node enable/disable requires a setEnabled mutation."
				});
			}
			return {
				ok: true,
				title: id === "flow.node.disable" ? "Disable Flow node" : "Enable Flow node",
				message: id === "flow.node.disable" ? "Flow node disabled." : "Flow node enabled.",
				mutation: mutation,
				refresh: true
			};
		}
		if ((id === "object.moveUp" || id === "object.moveDown") && isFlowStepTarget(request)) {
			var move = flowTreeService().stepSiblingMutation(request, blocks, String(request.targetObject.path),
				id === "object.moveUp", flowTreeServiceEnv());
			return move ? { ok: true, message: "", mutation: move, refresh: true }
				: { ok: true, message: "The object is already at this end.", changed: false };
		}
		var entityField = id === ADD_FIELD_LIKE ? entityFieldTarget(request) : null;
		if (entityField) {
			// first the lines to add, which the Studio shows, then the ones it chose
			if (!Array.isArray(payload.changes)) {
				return { ok: true, message: "The web Studio shows the lines that add this field to the Flows and the pages, and writes the ones you choose.", additions: flowTreeService().entityFieldAdditions({ entity: entityField.entity, field: entityField.field, like: payload.like }, flowTreeServiceEnv()) };
			}
			return { ok: true, message: "", refresh: true, mutation: { op: "addFieldLike", path: entityField.path, value: { like: payload.like, changes: payload.changes } } };
		}
		if (id === "flow.outputSchema.inspect") {
			var output = outputSchemaRequest(Object.assign({}, request, payload, {
				source: payload.source || "effective"
			}), blocks);
			return Object.assign({
				ok: output.ok !== false,
				title: "Flow output schema",
				message: output.ok === false ? actionErrorMessage(output) : outputSchemaMessage(output),
				schema: output.schema || null
			}, output.ok === false ? { error: output.error } : {});
		}
		if (id === "flow.outputSchema.resetLearned") {
			var reset = resetSchemaRequest(Object.assign({}, request, payload));
			return {
				ok: reset.ok !== false,
				title: "Flow output schema",
				message: reset.deleted ? "Learned Flow result schemas have been deleted." : "No learned Flow result schema was found.",
				refresh: true,
				details: reset
			};
		}
		if (id === "flow.nodeOutputSchema.inspect") {
			var target = request.targetObject || {};
			var definition = target.definition || {};
			var node = nodeOutputSchemaRequest(Object.assign({}, request, payload, {
				nodeId: payload.nodeId || definition.id || ""
			}), blocks);
			return Object.assign({
				ok: node.ok !== false,
				title: "Flow node output schema",
				message: node.ok === false ? actionErrorMessage(node) : "",
				schema: node.schema || node.effective || null,
				details: node
			}, node.ok === false ? { error: node.error } : {});
		}
		if (id === "flow.cache.clear") {
			var cleared = clearRuntimeCaches();
			return {
				ok: true,
				title: "Flow runtime",
				message: "Flow runtime caches have been cleared.",
				refresh: true,
				refreshPalette: true,
				details: cleared
			};
		}
		if (id === "frontbuilder.svelte.generate") {
			return frontendRunAction(request, blocks, "generate");
		}
		if (id === "frontbuilder.svelte.build") {
			return frontendRunAction(request, blocks, "build");
		}
		if (id === "frontbuilder.svelte.openBuilt") {
			var builtUrl = frontendBuiltUrl(request);
			return {
				ok: builtUrl !== "",
				title: "Svelte frontbuilder",
				message: builtUrl ? "Opening built production frontend." : "Unable to resolve built production URL.",
				openUrl: builtUrl,
				browser: builtUrl ? frontendStudioBrowser(request, builtUrl, "Svelte production frontend", "frontbuilder.svelte.prod") : null,
				acceptance: builtUrl ? frontendAcceptancePlan(builtUrl, request) : null
			};
		}
		if (id === "frontbuilder.svelte.dev.sync") {
			return frontendSyncDev(request, blocks);
		}
		if (id === "frontbuilder.svelte.dev.start") {
			return frontendStartDev(request, blocks);
		}
		if (id === "frontbuilder.svelte.dev.stop") {
			return frontendStopDev(request, blocks);
		}
		if (id === "frontbuilder.svelte.dev.open") {
			return frontendOpenDev(request);
		}
		return failure("contextAction", {
			code: "UNKNOWN_CONTEXT_ACTION",
			message: "Unknown Flow context action: " + id
		});
	}

	function actionErrorMessage(result) {
		var error = result && result.error;
		return error ? String(error.message || error) : "Flow action failed.";
	}

	function outputSchemaMessage(output) {
		var source = String(output && output.source || "");
		var schemaSource = String(output && output.schemaSource || "");
		var warnings = output && output.warnings || [];
		var parts = [];
		if (source || schemaSource) {
			parts.push("Schema source: " + (schemaSource || source));
		}
		if (warnings.length) {
			parts.push("Warnings: " + warnings.map(function (warning) {
				return String(warning.message || warning.code || warning);
			}).join("; "));
		}
		return parts.join("\n");
	}

	function searchNeedle(request) {
		return flowTreeService().searchNeedle(request, flowTreeServiceEnv());
	}

	function searchMatches(text, needle) {
		return flowTreeService().searchMatches(text, needle, flowTreeServiceEnv());
	}

	function searchSnippet(text, needle) {
		return flowTreeService().searchSnippet(text, needle, flowTreeServiceEnv());
	}

	function isSampleFlowName(flowName) {
		return String(flowName || "").indexOf("sample_") === 0;
	}

	// called for every node of a walk: the slot names only need the block catalog
	var childSlotNamesEnv = { blockName: blockName, blockCatalog: readOnlyBlockCatalog };

	// The variables a slot of a block receives, as its FlowScript function declares them: function ({chunk}) { ... }
	function childSlotParams(blocks, node, slot) {
		var block = blocks && blocks[blockName(node)];
		var slots = block && (blockCatalog(block) || {}).slots || [];
		for (var i = 0; i < slots.length; i++) {
			if (slots[i] && slots[i].name === slot && Array.isArray(slots[i].params)) return slots[i].params.slice(0);
		}
		return [];
	}

	function childSlotNamesForMutation(blocks, node) {
		return flowTreeService().childSlotNamesForMutation(blocks, node, childSlotNamesEnv);
	}

	function catalogService() {
		return loadEngineModule("catalog-service.js");
	}

	function catalogServiceEnv() {
		return {
			sourcePaths: sourcePaths(),
			File: File,
			engineDir: engineDir,
			projectDir: projectDir,
			resourcePath: resourcePath,
			normalizeTree: normalizeTree,
			blockCatalog: blockCatalog,
			blockNamespace: blockNamespace,
			blockLocalName: blockLocalName,
			resolveBlockIcon: resolveBlockIcon,
			schemaSummary: schemaSummary,
			schemaContractSummary: function (schema, options) { return schemaUtils().summary(schema, schemaUtilsEnv(), options); },
			loadTypes: loadTypes,
			listFlowLibraries: listFlowLibraries,
			flowProviderName: flowProviderName,
			sha256Hex: sha256Hex,
			responseBudget: responseBudget
		};
	}

	function blockDescriptor(block) {
		return catalogService().blockDescriptor(block, catalogServiceEnv());
	}

	function typeDescriptor(type) {
		return catalogService().typeDescriptor(type, catalogServiceEnv());
	}

	function compactBlockDescriptor(descriptor, options) {
		return catalogService().compactBlockDescriptor(descriptor, catalogServiceEnv(), options);
	}

	function summaryBlockDescriptor(descriptor) {
		return catalogService().summaryBlockDescriptor(descriptor, catalogServiceEnv());
	}

	function summaryPropertyDescriptor(property) {
		return catalogService().summaryPropertyDescriptor(property, catalogServiceEnv());
	}

	function blockSignature(descriptor) {
		return catalogService().blockSignature(descriptor, catalogServiceEnv());
	}

	function catalogDefinition(blocks, options) {
		return catalogService().catalogDefinition(blocks, options, catalogServiceEnv());
	}

	function catalogTypes(blocks, types) {
		return catalogService().catalogTypes(blocks, types, catalogServiceEnv());
	}

	function compact(value) {
		return value === undefined || value === null ? "" : JSON.stringify(normalizeTree(value));
	}

	function compactPlain(value) {
		if (value === undefined || value === null) {
			return "";
		}
		try {
			var json = JSON.stringify(value);
			return json === undefined ? "" : json;
		} catch (e) {
			return compact(value);
		}
	}

	function flowSummaryService() {
		return loadEngineModule("flow-summary-service.js");
	}

	function flowSummaryEnv() {
		return {
			templateSyntax: templateSyntax(),
			nodeOutputPath: nodeOutputPath,
			normalizeTree: normalizeTree,
			nodeProps: nodeProps
		};
	}

	function flowSummaryApi() {
		return flowSummaryService().create(flowSummaryEnv());
	}

	function summaryText(value, max) {
		return flowSummaryApi().text(value, max);
	}

	var flowSummary = {
		text: summaryText,
		value: function (value, max) {
			return flowSummaryApi().value(value, max);
		},
		prop: function (node, key) {
			return flowSummaryApi().prop(node, key);
		},
		input: function (node) {
			return flowSummaryApi().input(node);
		},
		assignment: function (node, operator) {
			return flowSummaryApi().assignment(node, operator);
		},
		output: function (node, action) {
			return flowSummaryApi().output(node, action);
		}
	};

	function propertyEditorBuilderEnv() {
		return {
			File: File,
			FileUtils: FileUtils,
			engineDir: engineDir,
			engineResourceFile: engineResourceFile,
			engineModuleFile: engineModuleFile,
			canonicalPath: canonicalPath,
			fileFingerprint: fileFingerprint,
			typesCacheKey: typesCacheKey,
			loadTypes: loadTypes,
			typeDescriptor: typeDescriptor,
			raise: raise
		};
	}

	function propertyEditorHtml() {
		var builder = loadEngineModule("property-editor-builder.js");
		var env = propertyEditorBuilderEnv();
		var cache = runtimeState.caches.propertyEditor;
		var key = builder.cacheKey(env);
		var cached = readRuntimeCache(cache, key);
		if (cached) {
			return cached;
		}
		return writeRuntimeCache(cache, key, builder.html(env), "Flow property editor HTML");
	}

	function engineCall(operation, requestJson, callback) {
		var memoized = MEMOIZED_FINGERPRINT_OPERATIONS[operation] === true;
		var previousFingerprints = memoized ? callFingerprints.get() : null;
		if (memoized) {
			callFingerprints.set(new JavaHashMap());
		}
		try {
			var request = parseRequest(requestJson);
			return withActiveRequest(request, function () {
				return response(callback(request), operation === "run" ? "result" : "");
			});
		} catch (e) {
			return response(operation === "flowCodeRun" ? addSourceLine(failure(operation, e), request, e) : failure(operation, e));
		} finally {
			if (memoized) {
				callFingerprints.set(previousFingerprints);
			}
		}
	}

	function tryDirectRequestable(ctx, target, input) {
		if (!sharedRuntime || typeof sharedRuntime.openChild !== "function") return null;
        var invocationStarted = JavaSystem.nanoTime();
		var reason = sharedRuntime.childEligibility(target, input);
		if (reason !== null) { sharedRuntime.rejectChild(String(reason)); return null; }
		var project = target.getProject();
        var engine = project.getFlowEngine(), targetEngine = engine ? String(engine.getEngineQName()).trim() : "";
        var callerEngine = String(ctx.request.engineQName || FlowEngineBridge.DEFAULT_ENGINE_QNAME).trim();
        if (callerEngine !== (targetEngine || String(FlowEngineBridge.DEFAULT_ENGINE_QNAME))) { sharedRuntime.rejectChild("provider"); return null; }
		var request = {
			engineQName: ctx.request.engineQName,
			project: String(project.getName()), projectDir: String(project.getDirPath()),
			flowName: String(target.getName()), flowQName: String(target.getQName()),
			flowSource: String(target.getFlowSource()), includeTrace: false,
			context: { project: String(project.getName()), sequence: String(target.getName()) },
			__deferResultSerializationSafety: true, __directInvocation: true
		};
		// Opting into the light context is a source contract, not an inference from
		// a block's text. Undeclared/custom Context consumers keep their requester.
		var resolved;
		try { resolved = flowRuntimeService().resolveRunPlan(request, null, flowRuntimeServiceEnv()); }
		catch (unprepared) { sharedRuntime.rejectChild("unprepared-contract"); return null; }
		var meta = resolved.plan.definition.flow || resolved.plan.definition._flow || {};
		if (meta.invocation !== "direct-v1") { sharedRuntime.rejectChild("context-contract"); return null; }
		var requiredAuthentication = meta.authenticatedContextRequired === undefined ? !!target.getAuthenticatedContextRequired() : meta.authenticatedContextRequired === true;
		var lease = sharedRuntime.openChild(target, input, requiredAuthentication, invocationStarted);
		if (lease === null) return null;
		try {
			request.context.connector = ""; request.context.transaction = "";
			try { request.context.convertigoUrl = String(lease.getConvertigoUrl()); } catch (noUrl) { request.context.convertigoUrl = ""; }
			try { request.context.projectUrl = String(lease.getProjectUrl()); } catch (noProjectUrl) { request.context.projectUrl = ""; }
			try { request.context.absoluteRequestedUrl = String(lease.getAbsoluteRequestedUrl()); } catch (noAbsoluteUrl) { request.context.absoluteRequestedUrl = ""; }
			request.input = {};
			var declarations = {};
			(resolved.plan.inputContract || []).forEach(function (entry) { declarations[entry.name] = entry; });
			Object.keys(input || {}).forEach(function (key) {
				var value = input[key], declaration = declarations[key];
				// Preserve the HTTP input contract for undeclared/text inputs. Typed
				// JSON objects and arrays need no textual transport inside this realm.
				if (value === undefined || value === null) value = "";
				else if (!declaration || declaration.textual || typeof value !== "object" || !sharedRuntime.canonicalData(value)) value = typeof value === "string" ? value : JSON.stringify(value);
				Object.defineProperty(request.input, key, { value: value, writable: true, enumerable: true, configurable: true });
			});
			try { request.tagContext = JSON.parse(String(TagManager.get().runContext(project))); }
			catch (unavailable) { if (ctx.request.tagContext) request.tagContext = ctx.request.tagContext; }
			Object.defineProperty(request, "__parentRun", { value: ctx });
			// The plan resolved above for this request (same source, same runtime): the child frame does not look it up again
			Object.defineProperty(request, "__resolvedPlan", { value: resolved });
			var result, applicative = false;
			try {
				result = runWithActiveRequest(request, null, 0);
				result.result = sharedRuntime.childResult(result.result, function (envelope) { return sanitizeSerializableRuntimeValue(envelope, "result"); });
			} catch (error) {
				result = failure("run", error);
				applicative = loadEngineModule("http-flow-failure.js").applicationError(error);
			}
			// failed: the error of the called Flow, told apart from a result that holds an error property;
			// applicative: that error is an application error, raised as such by the caller
			return { handled: true, value: result.ok ? result.result : { error: result.error }, failed: !result.ok, applicative: !result.ok && applicative };
		} finally { lease.close(); }
	}

	function runWithActiveRequest(request, functionProfile, activeStarted) {
		var fallbackPrevious = executionState().activeRequestFallback;
		executionState().activeRequestFallback = request;
		var bodyStarted = functionProfile ? JavaSystem.nanoTime() : 0;
		var bodyFinished = 0;
		if (functionProfile) {
			functionProfile.activeEnterMs = Number(bodyStarted - activeStarted) / 1000000;
		}
		var value;
		try {
			request.__deferResultSerializationSafety = true;
			value = runFlowRequest(request);
		} finally {
			if (functionProfile) {
				bodyFinished = JavaSystem.nanoTime();
				functionProfile.activeBodyMs = Number(bodyFinished - bodyStarted) / 1000000;
			}
			executionState().activeRequestFallback = fallbackPrevious;
		}
		if (functionProfile) {
			var activeFinished = JavaSystem.nanoTime();
			functionProfile.activeExitMs = Number(activeFinished - bodyFinished) / 1000000;
			functionProfile.activeRunMs = Number(activeFinished - activeStarted) / 1000000;
		}
		return value;
	}

	function flowRunCall(requestJson, detach, allocationTrace) {
		var previousAllocationProfiler = executionState().allocationProfiler;
		executionState().allocationProfiler = allocationTrace || null;
		try {
			var parseStarted = JavaSystem.nanoTime();
			var allocation = executionState().allocationProfiler ? executionState().allocationProfiler.open("boundary", "input-parse", "") : null;
			var request;
			try { request = parseRequest(requestJson); } finally { if (allocation) allocation.close(); }
			var profileRequest = request.profile === true || request.profile === "envelope";
			var functionProfile = profileRequest ? {
				parseRequestMs: Number(JavaSystem.nanoTime() - parseStarted) / 1000000
			} : null;
			var activeStarted = profileRequest ? JavaSystem.nanoTime() : 0;
			var value = runWithActiveRequest(request, functionProfile, activeStarted);
			if (value && value.ok === false) {
				addSourceLine(value, request);
				requesterError(value);
				if (typeof context !== "undefined" && context) loadEngineModule("http-flow-failure.js").apply(request, value, context);
			}
			return response(value, "result", functionProfile, detach);
		} catch (e) {
			var failed = requesterError(addSourceLine(failure("run", e), request, e));
			if (typeof context !== "undefined" && context) loadEngineModule("http-flow-failure.js").apply(request, failed, context, e);
			return response(failed, "", null, detach);
		} finally { executionState().allocationProfiler = previousAllocationProfiler; }
	}

	function projectCall(operation, requestJson, callback) {
		return engineCall(operation, requestJson, function (request) {
			return withProjectDir(request.projectDir, function () {
				return callback(request);
			});
		});
	}

	function staticCall(operation, callback) {
		try {
			return response(callback());
		} catch (e) {
			return response(failure(operation, e));
		}
	}

	var api = {
		// The bridge may re-enter runObject on the same thread/project generation.
		// Invocation context is stacked by Java; requests and execution frames stay local.
		supportsNestedExecution: true,
		supportsStatelessExecution: true,
		tagContribution: function (requestJson) {
			return projectCall("tagContribution", requestJson, function () {
				return { ok: true, descriptor: projectConfigService().tagContribution(loadProjectEngineDefinition()) };
			});
		},
		preload: function (requestJson) {
			return projectCall("preload", requestJson, function (request) {
				return preloadProjectRequest(request);
			});
		},

		prepare: function (requestJson) {
			return engineCall("prepare", requestJson, function (request) {
				var started = JavaSystem.nanoTime();
				var blocks = loadBlocks(true);
				var catalogMs = Number(JavaSystem.nanoTime() - started) / 1000000;
				var compileStarted = JavaSystem.nanoTime();
				var plan = compileFlowPlan(request, blocks);
				return {
					ok: true,
					flowQName: String(request.flowQName || ""),
					blockCount: Object.keys(plan.blocks || {}).length,
					catalogMs: catalogMs,
					compileMs: Number(JavaSystem.nanoTime() - compileStarted) / 1000000,
					durationMs: Number(JavaSystem.nanoTime() - started) / 1000000
				};
			});
		},

		run: function (requestJson) {
			return flowRunCall(requestJson);
		},

		// Optional bridge protocol; standalone callers can inspect the sanitized
		// object synchronously. Java supplies the owning-realm detachment function.
		runObject: function (requestJson, detach, allocationTrace) {
			return flowRunCall(requestJson, detach || function (payload) { return payload; }, allocationTrace);
		},

		analyze: function (requestJson) {
			return engineCall("analyze", requestJson, function (request) {
				return analyzeFlowSource(loadBlocks(), request.flowSource, request);
			});
		},

		context: function (requestJson) {
			return engineCall("context", requestJson, function (request) {
				return contextForFlowRequest(loadBlocks(), request);
			});
		},

		search: function (requestJson) {
			return engineCall("search", requestJson, function (request) {
				return searchFlowRequest(request, loadBlocks());
			});
		},

		schemaReset: function (requestJson) {
			return engineCall("schemaReset", requestJson, function (request) {
				return resetSchemaRequest(request);
			});
		},

		resourceSearch: function (requestJson) {
			return engineCall("resourceSearch", requestJson, function (request) {
				return resourceSearchRequest(request);
			});
		},

		resourceList: function (requestJson) {
			return engineCall("resourceList", requestJson, function (request) {
				return resourceListRequest(request);
			});
		},

		resourceGet: function (requestJson) {
			return engineCall("resourceGet", requestJson, function (request) {
				return resourceGetRequest(request);
			});
		},

		resourcePatch: function (requestJson) {
			return engineCall("resourcePatch", requestJson, function (request) {
				return resourcePatchRequest(request);
			});
		},

		resourceDelete: function (requestJson) {
			return engineCall("resourceDelete", requestJson, function (request) {
				return resourceDeleteRequest(request);
			});
		},

		outputSchema: function (requestJson) {
			return engineCall("outputSchema", requestJson, function (request) {
				return outputSchemaRequest(request);
			});
		},

		nodeOutputSchema: function (requestJson) {
			return engineCall("nodeOutputSchema", requestJson, function (request) {
				return nodeOutputSchemaRequest(request, loadBlocks());
			});
		},

		contextMenu: function (requestJson) {
			return engineCall("contextMenu", requestJson, function (request) {
				return contextMenuRequest(request, loadBlocks());
			});
		},

		contextAction: function (requestJson) {
			return engineCall("contextAction", requestJson, function (request) {
				return contextActionRequest(request, loadBlocks());
			});
		},

		// { entity, field }: the places of the Flows and of the model a field goes through, or would go to
		entityFieldPlaces: function (requestJson) {
			return engineCall("entityFieldPlaces", requestJson, function (request) {
				return flowTreeService().entityFieldPlaces(request, flowTreeServiceEnv());
			});
		},

		// { targetObject }: what uses an object of the tree, as the References view of the Studio lists it
		objectUsages: function (requestJson) {
			return engineCall("objectUsages", requestJson, function (request) {
				return flowTreeService().objectUsages(request, flowTreeServiceEnv());
			});
		},

		writeCodeMirror: function (requestJson) {
			return projectCall("writeCodeMirror", requestJson, function (request) {
				return writeFlowCodeMirrorRequest(request, loadBlocks());
			});
		},

		propertyEditor: function () {
			return staticCall("propertyEditor", function () {
				return { ok: true, html: propertyEditorHtml() };
			});
		},

		propertyValue: function (requestJson) {
			return engineCall("propertyValue", requestJson, function (request) {
				var definition = request.propertyDefinition || {};
				var type = loadTypes()[String(definition.kind || definition.type || "")] || {};
				var object = /^(object|fields)$/.test(definition.kind || definition.type);
				// (an object, whatever of its kind and its type tells it)
				if (object) definition = Object.assign({}, definition, { type: "object" });
				try {
					var written = writtenValue(request.text, definition);
					if (written === undefined) written = loadEngineModule("property-value-codec.js").decode(request.text, definition, type);
					return { ok: true, value: object ? componentObject(written, definition) : written };
				} catch (error) {
					raise("INVALID_PROPERTY_VALUE", String(error.message || error));
				}
			});
		},

		icons: function (requestJson) {
			return engineCall("icons", requestJson, function (request) {
				return iconCatalogRequest(request);
			});
		},

		dependencies: function (requestJson) {
			return projectCall("dependencies", requestJson, function () {
				return defaultsHistoryService().dependenciesRequest(defaultsHistoryEnv());
			});
		},

		cacheInfo: function () {
			return staticCall("cacheInfo", cacheInfoRequest);
		},

		cacheClear: function (requestJson) {
			// FlowEngineBridge.clearEngineRuntimeDataCaches passes the empty JSON
			// argument for pool refresh AND disposal. Public cache.clear/Studio actions
			// call clearRuntimeCaches() directly; standalone explicit clears use no args.
			var localOnly = requestJson !== undefined && requestJson !== null && String(requestJson) === "{}";
			return staticCall("cacheClear", function () { return clearRuntimeCaches(localOnly); });
		},

		catalog: function (requestJson) {
			return engineCall("catalog", requestJson, function (request) {
				var blocks = loadBlocks();
				if (request.flowSource !== undefined && request.flowSource !== null && String(request.flowSource).trim() !== "") {
					try {
						var definition = parseSource(sourceForFlowRequest(request, blocks));
						blocks = blocksWithFlowHelpers(blocks, definition);
					} catch (e) {
					}
				}
				var out = Object.assign({ ok: true }, catalogDefinition(blocks, {
					detail: request.detail || request.mode || "full",
					includeIcons: request.includeIcons !== false,
					includePrivate: request.includePrivate === true,
					includeInternal: request.includeInternal === true,
					query: request.query || request.q || "",
					namespace: request.namespace || "",
					provider: request.provider || "",
					origin: request.origin || "",
					limit: request.limit,
					cursor: request.cursor,
					answerBefore: request.answerBefore,
					timeoutMs: request.timeoutMs,
					maxResponseKB: request.maxResponseKB,
					minItems: request.minItems,
					doc: request.doc,
					hints: request.hints
				}));
				var projectConfig = projectEngineDefinitionForRequest(request).config || {};
				out.frontendBlocks = frontendBlocksForConfig(projectConfig);
				out.frontendCreateDescriptors = frontendCreateDescriptorsForConfig(projectConfig);
				return out;
			});
		},

		describeTree: function (requestJson) {
			return projectCall("describeTree", requestJson, function (request) {
				return describeTreeRequest(request, loadBlocks(), true);
			});
		},

		authoringTree: function (requestJson) {
			return projectCall("authoringTree", requestJson, function (request) {
				return authoringTreeRequest(request, loadBlocks());
			});
		},

		authoringContract: function (requestJson) {
			return projectCall("authoringContract", requestJson, function (request) {
				return authoringContractRequest(request, loadBlocks());
			});
		},

		authoringPalette: function (requestJson) {
			return projectCall("authoringPalette", requestJson, function (request) {
				return authoringPaletteRequest(request, loadBlocks());
			});
		},

		authoringWarmupPlan: function (requestJson) {
			return projectCall("authoringWarmupPlan", requestJson, function (request) {
				return authoringWarmupPlanRequest(request);
			});
		},

		authoringMutate: function (requestJson) {
			return projectCall("authoringMutate", requestJson, function (request) {
				return withPropertyRefusal(request, function () {
					return withMissingLibrary(function () { return authoringMutateRequest(request, loadBlocks()); });
				});
			});
		},

		syncInputs: function (requestJson) {
			return projectCall("syncInputs", requestJson, function (request) {
				return syncProjectFlowInputsRequest(request, null);
			});
		},

		applyMutation: function (requestJson) {
			return engineCall("applyMutation", requestJson, function (request) {
				return withPropertyRefusal(request, function () { return applyMutationRequest(request, loadBlocks()); });
			});
		},

		applySourceMutation: function (requestJson) {
			return engineCall("applySourceMutation", requestJson, function (request) {
				return applySourceMutationRequest(request, loadBlocks());
			});
		},

		flowSourceGet: function (requestJson) {
			return projectCall("flowSourceGet", requestJson, function (request) {
				return flowScriptGetRequest(loadBlocks(), request);
			});
		},

		flowSourceValidate: function (requestJson) {
			return projectCall("flowSourceValidate", requestJson, function (request) {
				return flowScriptValidateRequest(loadBlocks(), request);
			});
		},

		flowSourcePatch: function (requestJson) {
			return projectCall("flowSourcePatch", requestJson, function (request) {
				return flowScriptPatchRequest(loadBlocks(), request);
			});
		},

		flowCodeGet: function (requestJson) {
			return projectCall("flowCodeGet", requestJson, function (request) {
				return flowCodeGetRequest(loadBlocks(), request);
			});
		},

		flowCodeStatus: function (requestJson) {
			return projectCall("flowCodeStatus", requestJson, function (request) {
				return flowCodeStatusRequest(loadBlocks(), request);
			});
		},

		flowCodeDiscard: function (requestJson) {
			return projectCall("flowCodeDiscard", requestJson, function (request) {
				return flowCodeDiscardRequest(loadBlocks(), request);
			});
		},

		flowCodeSet: function (requestJson) {
			return projectCall("flowCodeSet", requestJson, function (request) {
				return flowCodeSetRequest(loadBlocks(), request);
			});
		},

		flowCodePatch: function (requestJson) {
			return projectCall("flowCodePatch", requestJson, function (request) {
				return flowCodePatchRequest(loadBlocks(), request);
			});
		},

		flowCodeCheck: function (requestJson) {
			return projectCall("flowCodeCheck", requestJson, function (request) {
				return flowCodeCheckRequest(loadBlocks(), request);
			});
		},

		flowCodeRg: function (requestJson) {
			return projectCall("flowCodeRg", requestJson, function (request) {
				return flowCodeRgRequest(loadBlocks(), request);
			});
		},

		blockCodeGet: function (requestJson) {
			return projectCall("blockCodeGet", requestJson, function (request) {
				return blockCodeGetRequest(loadBlocks(), request);
			});
		},

		blockCodeSet: function (requestJson) {
			return projectCall("blockCodeSet", requestJson, function (request) {
				return blockCodeSetRequest(loadBlocks(), request);
			});
		},

		blockCodeCheck: function (requestJson) {
			return projectCall("blockCodeCheck", requestJson, function (request) {
				return blockCodeCheckRequest(loadBlocks(), request);
			});
		},

		blockCodePatch: function (requestJson) {
			return projectCall("blockCodePatch", requestJson, function (request) {
				return blockCodePatchRequest(loadBlocks(), request);
			});
		},

		blockCodeRg: function (requestJson) {
			return projectCall("blockCodeRg", requestJson, function (request) {
				return blockCodeRgRequest(loadBlocks(), request);
			});
		},

		flowCodeRun: function (requestJson) {
			return projectCall("flowCodeRun", requestJson, function (request) {
				var ran = flowCodeRunRequest(loadBlocks(), request);
				return ran && ran.ok === false && ran.__flowRunSource ? addSourceLine(ran, request, ran) : ran;
			});
		},

		flowCodeAnalyze: function (requestJson) {
			return projectCall("flowCodeAnalyze", requestJson, function (request) {
				return flowCodeAnalyzeRequest(loadBlocks(), request);
			});
		},

		flowCodePromote: function (requestJson) {
			return projectCall("flowCodePromote", requestJson, function (request) {
				return flowCodePromoteRequest(loadBlocks(), request);
			});
		},

		flowCodeMigrateV3: function (requestJson) {
			return projectCall("flowCodeMigrateV3", requestJson, function (request) {
				return flowCodeMigrateV3Request(loadBlocks(), request);
			});
		},

		requestableList: function (requestJson) {
			return projectCall("requestableList", requestJson, function (request) {
				return requestableListRequest(request);
			});
		},

		requestableSchema: function (requestJson) {
			return projectCall("requestableSchema", requestJson, function (request) {
				return requestableSchemaRequest(request);
			});
		},

		types: function (requestJson) {
			return staticCall("types", function () {
				return Object.assign({ ok: true }, typeList(loadBlocks()));
			});
		},

		typeGet: function (requestJson) {
			return engineCall("typeGet", requestJson, function (request) {
				return getTypeSource(loadTypes(), request.name);
			});
		},

		typeCreate: function (requestJson) {
			return engineCall("typeCreate", requestJson, function (request) {
				return createProjectType(loadTypes(), request.name, request, request.overwrite === true);
			});
		},

		blockGet: function (requestJson) {
			return engineCall("blockGet", requestJson, function (request) {
				return getBlockSource(loadBlocks(), request.name, request);
			});
		},

		blockCreate: function (requestJson) {
			return engineCall("blockCreate", requestJson, function (request) {
				return createProjectBlock(loadBlocks(), request.name, request, request.overwrite === true);
			});
		},

		blockDuplicate: function (requestJson) {
			return engineCall("blockDuplicate", requestJson, function (request) {
				return duplicateProjectBlock(loadBlocks(), request.fromName || request.from, request.toName || request.name, request.overwrite === true);
			});
		},

		blockEdit: function (requestJson) {
			return engineCall("blockEdit", requestJson, function (request) {
				return editProjectBlock(loadBlocks(), request.name, request);
			});
		}
	};
	frontendBuilderWarmup();
	return sharedRuntime ? Object.freeze(api) : api;
}())
