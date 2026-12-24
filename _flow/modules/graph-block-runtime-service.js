(function () {
	// The kind a property is read with when it declares only a type, as the FlowScript compiler lowers its value
	// (flowScriptPropKind of flow-script-parser-service): a list, an object, a boolean or a number is an expression, a
	// string a template, another type a value. Reading the type as the kind gave the block the text of its argument:
	// "input.months" for an integer property given input.months, "false" for a boolean one given false.
	function propertyKind(descriptor) {
		descriptor = descriptor || {};
		if (descriptor.kind) {
			return String(descriptor.kind);
		}
		var type = String(descriptor.type || "").toLowerCase();
		if (type === "expression" || type === "path" || type === "template") {
			return type;
		}
		if (type === "string") {
			return "template";
		}
		if (type === "array" || type === "object" || type === "boolean" || type === "number" || type === "integer") {
			return "expression";
		}
		return "value";
	}

	function create(env) {
		var File = env.File;
		var FileUtils = env.FileUtils;
		var normalizeTree = env.normalizeTree;
		var raise = env.raise;
		var blockImplementation = env.blockImplementation;
		var validateBlockImplementationSource = env.validateBlockImplementationSource;
		var validateBlockHooksSource = env.validateBlockHooksSource;
		var parseYamlSource = env.parseYamlSource;
		var graphBlockCatalog = env.graphBlockCatalog;
		var blockName = env.blockName;
		var blockCatalog = env.blockCatalog;
		var nodeProps = env.nodeProps;
		var summaryText = env.summaryText;
		var renderTemplateTree = env.renderTemplateTree;
		var readScopePath = env.readScopePath;
		var graphBlockStackLabel = env.graphBlockStackLabel;
		var compileTemplateTree = env.compileTemplateTree;
		var nanoTime = env.nanoTime || function () { return 0; };

	function profileDuration(started) {
		return Number(nanoTime() - started) / 1000000;
	}

	function profileCount(ctx, name) {
		if (!ctx || !ctx.profile) {
			return;
		}
		var hotPath = ctx.profile.hotPath || (ctx.profile.hotPath = {});
		hotPath[name] = Number(hotPath[name] || 0) + 1;
	}

	function profileAdd(ctx, name, started) {
		if (!ctx || !ctx.profile) {
			return;
		}
		var hotPath = ctx.profile.hotPath || (ctx.profile.hotPath = {});
		hotPath[name] = Number(hotPath[name] || 0) + profileDuration(started);
	}

	function blockImplementationFile(definition, file, config) {
		config = config || blockImplementation(definition);
		var filename = String(config.file || config.source || "").trim();
		if (!filename) {
			raise("MISSING_BLOCK_IMPLEMENTATION", "Block \"" + definition.name + "\" needs an implementation file.",
				null, "Use implementation.file in the block YAML.");
		}
		var implementationFile = new File(filename);
		if (!implementationFile.isAbsolute()) {
			implementationFile = new File(file.getParentFile(), filename);
		}
		if (!implementationFile.isFile()) {
			raise("UNKNOWN_BLOCK_IMPLEMENTATION", "Unknown block implementation file: " + implementationFile.getAbsolutePath());
		}
		return implementationFile;
	}

	function loadBlockScript(file, label) {
		var source = String(FileUtils.readFileToString(file, "UTF-8"));
		var script = env.evalCompiledSource(source, env.canonicalPath(file), env.fileFingerprint(file));
		if (!script || typeof script !== "object") {
			raise("INVALID_BLOCK_IMPLEMENTATION", "Invalid " + label + ": " + file.getAbsolutePath(),
				null, "The script must evaluate to an object.");
		}
		script.__flowFile = String(file.getAbsolutePath());
		return script;
	}

	function loadRhinoBlockImplementation(definition, file) {
		var implementation = blockImplementation(definition);
		if (definition.__rhinoCode !== undefined && definition.__rhinoCode !== null) {
			var inlineScript = validateBlockImplementationSource(definition.__flowBlockId || definition.name, definition.__rhinoCode);
			var inlineEntry = String(implementation.entry || "run");
			if (typeof inlineScript[inlineEntry] !== "function") {
				raise("INVALID_BLOCK_IMPLEMENTATION", "Inline block implementation has no " + inlineEntry + "(ctx, node): " + file.getAbsolutePath());
			}
			return {
				file: file,
				script: inlineScript,
				entry: inlineEntry,
				inline: true
			};
		}
		var scriptFile = blockImplementationFile(definition, file, implementation);
		var script = loadBlockScript(scriptFile, "block implementation");
		["catalog", "name", "private", "displayName", "analyze", "analyzeShallow"].forEach(function (key) {
			if (script[key] !== undefined) {
				raise("INVALID_BLOCK_IMPLEMENTATION", "Block runtime implementation must not define " + key + ": " + scriptFile.getAbsolutePath(),
					null, "Move static metadata to _meta in *.block.js and dynamic display/analyze code to hooks.file.");
			}
		});
		var entry = String(implementation.entry || "run");
		if (typeof script[entry] !== "function") {
			raise("INVALID_BLOCK_IMPLEMENTATION", "Block implementation has no " + entry + "(ctx, node): " + scriptFile.getAbsolutePath());
		}
		return {
			file: scriptFile,
			script: script,
			entry: entry
		};
	}

	function validateBlockFlowImplementationDefinition(name, definition) {
		definition = normalizeTree(definition || {});
		if (!definition.version) {
			definition.version = 1;
		}
		if (!definition.nodes) {
			definition.nodes = [];
		}
		if (Object.prototype.toString.call(definition.nodes) !== "[object Array]") {
			raise("INVALID_BLOCK_IMPLEMENTATION", "Flow block implementation \"" + name + "\" must define a nodes array.");
		}
		return definition;
	}

	function validateBlockFlowImplementationSource(name, source) {
		return validateBlockFlowImplementationDefinition(name, parseYamlSource(source, "version: 1\nnodes: []\n"));
	}

	function loadFlowBlockImplementation(definition, file) {
		var implementation = blockImplementation(definition);
		var flowFile = blockImplementationFile(definition, file, implementation);
		var source = String(FileUtils.readFileToString(flowFile, "UTF-8"));
		return {
			file: flowFile,
			definition: validateBlockFlowImplementationSource(definition.name, source)
		};
	}

	function loadBlockHooks(definition, file) {
		var hooks = definition.hooks;
		if (!hooks) {
			return {};
		}
		if (typeof hooks === "string") {
			hooks = { file: hooks };
		}
		hooks = normalizeTree(hooks);
		if (!hooks.file) {
			return hooks;
		}
		var hookFile = blockImplementationFile(definition, file, hooks);
		var script = loadBlockScript(hookFile, "block hooks");
		Object.keys(hooks).forEach(function (key) {
			if (key !== "file" && script[key] === undefined) {
				script[key] = hooks[key];
			}
		});
		return script;
	}


	function graphBlockDisplayName(definition, node) {
		var props = nodeProps(node);
		var display = definition.displayName || definition.display || "";
		if (display) {
			return summaryText(renderTemplateTree({
				scopes: {
					request: {},
					input: props,
					config: {},
					result: {},
					trace: {},
					current: null,
					local: {}
				},
				read: function (path) {
					return readScopePath(this.scopes, path);
				}
			}, display));
		}
		var out = env.nodeOutputPath(node);
		return out ? definition.name + " -> " + out : definition.name;
	}

	// The values of an array or object literal given to an expression property ([local.row], { a: input.x }): its
	// elements written as ${...} are evaluated, any other text (a former {{ }} included) stays as written.
	function renderExpressionLiteral(ctx, value) {
		if (typeof value === "string") {
			return /^\s*\$\{/.test(value) ? ctx.template(value) : value;
		}
		if (value && Object.prototype.toString.call(value) === "[object Array]") {
			return value.map(function (item) { return renderExpressionLiteral(ctx, item); });
		}
		if (value && typeof value === "object") {
			var out = {};
			Object.keys(value).forEach(function (key) { out[key] = renderExpressionLiteral(ctx, value[key]); });
			return out;
		}
		return value;
	}

	function resolveGraphBlockProp(ctx, descriptor, value) {
		descriptor = descriptor || {};
		var kind = propertyKind(descriptor);
		var mode = descriptor.mode || "";
		if (value === undefined && descriptor["default"] !== undefined) {
			value = descriptor["default"];
		}
		if (kind === "expression") {
			if (value && typeof value === "object") {
				return renderExpressionLiteral(ctx, ctx.literal(value));
			}
			return ctx.expr(value);
		}
		if (kind === "template") {
			return ctx.template(value);
		}
		if (kind === "literal" || kind === "text" || kind === "schema" || kind === "secret") {
			return ctx.literal(value);
		}
		if (kind === "path" && mode === "write") {
			return value;
		}
		if (kind === "value" || kind === "") {
			return ctx.template(ctx.literal(value));
		}
		return ctx.template(ctx.literal(value));
	}

	function compileGraphBlockProp(descriptor, value) {
		descriptor = descriptor || {};
		var kind = propertyKind(descriptor);
		var mode = descriptor.mode || "";
		if (value === undefined && descriptor["default"] !== undefined) {
			value = descriptor["default"];
		}
		if (kind === "template" || kind === "value" || kind === "") {
			if (typeof compileTemplateTree === "function") {
				return compileTemplateTree(value);
			}
			return function (ctx) { return resolveGraphBlockProp(ctx, descriptor, value); };
		}
		if (kind === "expression") {
			if (value && typeof value === "object") {
				return function (ctx) { return renderExpressionLiteral(ctx, ctx.literal(value)); };
			}
			return function (ctx) { return ctx.expr(value); };
		}
		if (kind === "literal" || kind === "text" || kind === "schema" || kind === "secret") {
			return function (ctx) { return ctx.literal(value); };
		}
		if (kind === "path" && mode === "write") {
			return function () { return value; };
		}
		return typeof compileTemplateTree === "function"
			? compileTemplateTree(value)
			: function (ctx) { return resolveGraphBlockProp(ctx, descriptor, value); };
	}

	function compileGraphBlockProps(node, catalog, preparedProps) {
		// compiles the properties of a node of a definition: the values of a relayed call are never compiled
		if (node && node.__flowRelayedProps) {
			raise("RELAYED_CALL_COMPILED", "The values of a call relayed by ctx.callBlock are never compiled: " + blockName(node) + ".");
		}
		var raw = preparedProps || ctxPropsForCompile(node);
		var descriptors = catalog.props || {};
		var fields = [];
		Object.keys(descriptors).forEach(function (key) {
			fields.push({ key: key, resolve: compileGraphBlockProp(descriptors[key], raw[key]) });
		});
		Object.keys(raw).forEach(function (key) {
			if (descriptors[key] === undefined) {
				fields.push({ key: key, resolve: function () { return raw[key]; } });
			}
		});
		return function (ctx) {
			var props = {};
			for (var i = 0; i < fields.length; i++) {
				props[fields[i].key] = fields[i].resolve(ctx);
			}
			return props;
		};
	}

	function ctxPropsForCompile(node) {
		var prepared = node && node.__flowRuntimeNode;
		return prepared && prepared.props ? prepared.props : nodeProps(node);
	}

	// A relayed call (ctx.callBlock) gives values, not source: each property given is read as data, as its kind reads a
	// relayed value (ctx.relayedProperty); the defaults of the properties left out are already evaluated.
	function relayedGraphBlockProps(ctx, node, catalog) {
		var props = ctx.props(node);
		var descriptors = catalog.props || {};
		Object.keys(node.props || {}).forEach(function (key) {
			var descriptor = descriptors[key] || {};
			props[key] = ctx.relayedProperty(props[key], propertyKind(descriptor));
		});
		return props;
	}

	function resolveGraphBlockProps(ctx, node, catalog) {
		if (node && node.__flowRelayedProps) {
			return relayedGraphBlockProps(ctx, node, catalog);
		}
		var prepared = node && node.__flowRuntimeNode;
		if (prepared && prepared.graphPropsCatalog === catalog && prepared.graphPropsResolver) {
			if (ctx.profile) {
				var hits = ctx.profile.hotPath || (ctx.profile.hotPath = {});
				hits.graphBlockPreparedPropsHits = Number(hits.graphBlockPreparedPropsHits || 0) + 1;
			}
			return prepared.graphPropsResolver(ctx);
		}
		var resolver = compileGraphBlockProps(node, catalog, ctx.props(node));
		if (prepared) {
			prepared.graphPropsCatalog = catalog;
			prepared.graphPropsResolver = resolver;
		}
		if (ctx.profile) {
			var misses = ctx.profile.hotPath || (ctx.profile.hotPath = {});
			misses.graphBlockPreparedPropsMisses = Number(misses.graphBlockPreparedPropsMisses || 0) + 1;
		}
		return resolver(ctx);
	}

	function prepareGraphBlock(node, block, props) {
		var catalog = block.__graphRuntimeCatalog || blockCatalog(block);
		return {
			catalog: catalog,
			graphName: String(block && block.name || blockName(node) || ""),
			nodes: block.__graphDefinition.nodes || [],
			resolveProps: compileGraphBlockProps(node, catalog, props)
		};
	}

	function runGraphBlock(ctx, node, block, prepared, capturedProps) {
		var profiled = !!ctx.profile;
		var totalStarted = profiled ? nanoTime() : 0;
		profileCount(ctx, "graphBlockCalls");
		var catalogStarted = profiled ? nanoTime() : 0;
		var catalog = prepared ? prepared.catalog : (block.__graphRuntimeCatalog || blockCatalog(block));
		profileAdd(ctx, "graphBlockCatalogMs", catalogStarted);
		var graphName = prepared ? prepared.graphName : String(block && block.name || blockName(node) || "");
		ctx.graphBlockStack = ctx.graphBlockStack || [];
		var maxDepth = Number(ctx.maxGraphBlockDepth || 128);
		if (ctx.graphBlockStack.length >= maxDepth) {
			var stack = ctx.graphBlockStack.concat([graphName]);
			raise("FLOW_GRAPH_BLOCK_DEPTH_LIMIT",
				"Composite Flow block call depth exceeded " + maxDepth + " calls: " + graphBlockStackLabel(stack),
				node,
				"Make the recursion converge, lower the input size, or raise maxGraphBlockDepth for this run.");
		}
		var previousInput = ctx.scopes.input;
		var previousProps = ctx.scopes.props;
		var previousLocal = ctx.scopes.local;
		var previousResult = ctx.scopes.result;
		var previousCurrent = ctx.scopes.current;
		var previousReturned = ctx.returned;
		var previousStopped = ctx.stopped;
		var previousSkipping = ctx.skipping;
		var previousLoopDepth = ctx.loopDepth;
		var defaults = block.__graphDefinition.flow && block.__graphDefinition.flow.config;
		var hasDefaults = defaults && Object.keys(defaults).length > 0;
		// Default-free blocks keep the existing lazy/no-copy config fast path.
		var previousConfig, scopedConfig;
		if (hasDefaults) {
			previousConfig = ctx.scopes.config;
			scopedConfig = env.effectiveConfig({ config: previousConfig }, block.__graphDefinition, {});
		}
		if (graphName) {
			ctx.graphBlockStack.push(graphName);
		}
		var propsStarted = profiled ? nanoTime() : 0;
		var resolvedProps;
		var bindings = ctx.allocationTrace ? ctx.allocationTrace.open("runtime", "input-bindings", graphName) : null;
		try {
		if (capturedProps !== undefined) {
			resolvedProps = capturedProps;
		} else if (prepared) {
			profileCount(ctx, "graphBlockPreparedRunnerHits");
			resolvedProps = prepared.resolveProps(ctx);
		} else {
			resolvedProps = resolveGraphBlockProps(ctx, node, catalog);
		}
		} finally { if (bindings) bindings.close(); }
		profileAdd(ctx, "graphBlockResolvePropsMs", propsStarted);
		var frameStarted = profiled ? nanoTime() : 0;
		ctx.scopes.props = resolvedProps;
		ctx.scopes.input = ctx.scopes.props;
		ctx.scopes.local = {};
		ctx.scopes.result = {};
		ctx.returned = undefined;
		ctx.stopped = false;
		ctx.skipping = false;
		ctx.loopDepth = 0;
		if (hasDefaults) ctx.scopes.config = scopedConfig;
		profileAdd(ctx, "graphBlockFrameEnterMs", frameStarted);
		try {
			var executeStarted = profiled ? nanoTime() : 0;
			try {
				var result = ctx.runNodes(prepared ? prepared.nodes : (block.__graphDefinition.nodes || []));
				if (ctx.returned !== undefined) {
					result = ctx.returned;
				} else if (ctx.scopes.result && Object.keys(ctx.scopes.result).length > 0) {
					result = ctx.scopes.result;
				}
				return result;
			} finally {
				profileAdd(ctx, "graphBlockExecuteMs", executeStarted);
			}
		} finally {
			var restoreStarted = profiled ? nanoTime() : 0;
			ctx.scopes.input = previousInput;
			ctx.scopes.props = previousProps;
			ctx.scopes.local = previousLocal;
			ctx.scopes.result = previousResult;
			ctx.scopes.current = previousCurrent;
			ctx.returned = previousReturned;
			ctx.stopped = previousStopped;
			ctx.skipping = previousSkipping;
			ctx.loopDepth = previousLoopDepth;
			if (hasDefaults) ctx.scopes.config = previousConfig;
			if (graphName) {
				ctx.graphBlockStack.pop();
			}
			profileAdd(ctx, "graphBlockFrameRestoreMs", restoreStarted);
			profileAdd(ctx, "graphBlockTotalMs", totalStarted);
		}
	}

	function analyzeGraphBlockDescriptor(ctx, node, catalog) {
		var raw = ctx.props(node);
		Object.keys(catalog.props || {}).forEach(function (key) {
			var descriptor = catalog.props[key] || {};
			var kind = propertyKind(descriptor);
			var mode = String(descriptor.mode || "");
			if (kind === "path" && mode === "write") {
				var value = raw[key] !== undefined ? raw[key] : descriptor["default"];
				if (value !== undefined && value !== null && String(value) !== "") {
					ctx.addPath(String(value));
				}
			}
		});
	}

	function implementationFor(ctx, block) {
		var rhino = block.__graphRhino;
		if (!rhino.factory) return rhino.script;
		var instances = ctx.implementationInstances || (ctx.implementationInstances = new Map());
		var instance = instances.get(block);
		if (!instance) { instance = rhino.factory(); instances.set(block, instance); }
		return instance;
	}

	var graphBlockPrototype = {
		catalog: function () {
			return normalizeTree(this.__graphRuntimeCatalog);
		},
		displayName: function (node) {
			var hooks = this.__graphHooks || {};
			if (typeof hooks.displayName === "function") {
				return hooks.displayName(node);
			}
			return graphBlockDisplayName(this.__blockDefinition, node);
		},
		analyze: function (ctx, node) {
			var hooks = this.__graphHooks || {};
			if (typeof hooks.analyze === "function") {
				return hooks.analyze(ctx, node);
			}
			analyzeGraphBlockDescriptor(ctx, node, this.__graphRuntimeCatalog);
			if (this.__blockImplementationRuntime === "flow" && ctx.withGraphBlock) {
				var block = this;
				ctx.withGraphBlock(node, block, function () {
					ctx.visitNodes(block.__graphDefinition.nodes || []);
				});
			} else if (this.__blockImplementationRuntime === "flow") {
				ctx.visitNodes(this.__graphDefinition.nodes || []);
			}
			if (ctx.visitSlots) {
				ctx.visitSlots(node, this.__graphRuntimeCatalog);
			}
		},
		analyzeShallow: function (ctx, node) {
			var hooks = this.__graphHooks || {};
			if (typeof hooks.analyzeShallow === "function") {
				return hooks.analyzeShallow(ctx, node);
			}
			analyzeGraphBlockDescriptor(ctx, node, this.__graphRuntimeCatalog);
		},
		debugContract: function (ctx, node) {
			if (this.__graphRhino) return implementationFor(ctx, this).debug || null;
			if (!this.__graphDefinition) return null;
			var block = this, catalog = block.__graphRuntimeCatalog || blockCatalog(block);
			return {
				resolve: function (ctx) { return resolveGraphBlockProps(ctx, node, catalog); },
				run: function (ctx, runNode, args) { return runGraphBlock(ctx, runNode, block, null, args); }
			};
		},
		run: function (ctx, node) {
			var rhino = this.__graphRhino;
			if (rhino) {
				return implementationFor(ctx, this)[rhino.entry](ctx, node);
			}
			return runGraphBlock(ctx, node, this);
		},
		prepareNode: function (node, helpers) {
			var rhino = this.__graphRhino;
			if (rhino && rhino.factory) {
				var self = this;
				return function (ctx) {
					var implementation = implementationFor(ctx, self);
					var runners = ctx.implementationRunners || (ctx.implementationRunners = new Map());
					var runner = runners.get(node);
					if (runner === undefined) {
						runner = typeof implementation.prepareNode === "function" ? implementation.prepareNode(node, helpers) : null;
						runners.set(node, runner);
					}
					return runner ? runner(ctx, node) : implementation[rhino.entry](ctx, node);
				};
			}
			if (rhino && typeof rhino.script.prepareNode === "function") {
				return rhino.script.prepareNode(node, helpers);
			}
			if (!this.__graphDefinition) {
				return null;
			}
			var block = this;
			var prepared = prepareGraphBlock(node, block, helpers && helpers.props);
			var runner = function (ctx) { return runGraphBlock(ctx, node, block, prepared); };
			return helpers && helpers.debug ? helpers.debug(runner, prepared.resolveProps,
				function (ctx, runNode, args) { return runGraphBlock(ctx, runNode, block, prepared, args); }) : runner;
		}
	};

	function graphBlockFromDefinition(definition, file, origin, provider) {
		var catalog = graphBlockCatalog(definition);
		var implementation = blockImplementation(definition);
		var runtime = implementation.runtime;
		var blockId = String(definition.__flowBlockId || definition.blockId || definition.name || "");
		var rhino = runtime === "rhino" ? loadRhinoBlockImplementation(definition, file) : null;
		var flow = runtime === "flow" ? (definition.__graphDefinition ? {
			definition: definition.__graphDefinition,
			file: file
		} : loadFlowBlockImplementation(definition, file)) : null;
		if (rhino && env.sharedRuntime && rhino.script.stateless === true) {
			// Explicit implementation contract: exports and prepared runners contain
			// no invocation-owned state. Undeclared implementations get a factory per frame.
			Object.freeze(rhino.script);
		} else if (rhino && env.sharedRuntime) {
			var source = rhino.inline ? String(definition.__rhinoCode) : String(FileUtils.readFileToString(rhino.file, "UTF-8"));
			rhino.factory = env.implementationFactory(source, "block-implementation:" + blockId, rhino.file);
		}
		var hooks = loadBlockHooks(definition, file);
		var block = Object.assign(Object.create(graphBlockPrototype), {
			name: blockId,
			"private": definition["private"] === true,
			visibility: definition.visibility || "",
			__blockDefinition: definition,
			__graphRuntimeCatalog: catalog,
			__blockImplementationRuntime: runtime,
			__graphHooks: hooks,
			__graphRhino: rhino
		});
		if (flow) {
			block.__graphDefinition = flow.definition;
		}
		block.__flowOrigin = origin;
		block.__flowProvider = provider || origin || "unknown";
		block.__flowFile = String(file.getAbsolutePath());
		block.__flowFormat = definition.__flowCode ? "flowscript-block" : "descriptor-block";
		if (definition.__flowCode) {
			block.__flowCode = String(definition.__flowCode);
		}
		if (rhino) {
			if (rhino.inline) {
				block.__rhinoCode = String(definition.__rhinoCode || "");
				block.__flowImplementationFile = "";
			} else {
				block.__flowImplementationFile = String(rhino.file.getAbsolutePath());
			}
		} else if (flow) {
			block.__flowImplementationFile = definition.__flowCode ? "" : String(flow.file.getAbsolutePath());
		}
		if (hooks.__flowFile) {
			block.__flowHooksFile = String(hooks.__flowFile);
		}
		return block;
	}

		return {
			validateBlockFlowImplementationSource: validateBlockFlowImplementationSource,
			graphBlockFromDefinition: graphBlockFromDefinition
		};
	}

	function serviceFor(env) {
		// The environment is published before its first descriptor is requested. Its
		// service must use the same single-flight registry, rather than racing to
		// define a non-writable property from two catalog builders.
		if (env.sharedRuntime) return env.sharedRuntime.prepare("service:graphBlockRuntime", function () { return create(env); });
		if (!env.__flowGraphBlockRuntimeService) {
			Object.defineProperty(env, "__flowGraphBlockRuntimeService", {
				value: create(env),
				enumerable: false
			});
		}
		return env.__flowGraphBlockRuntimeService;
	}

	return {
		propertyKind: propertyKind,
		validateBlockFlowImplementationSource: function (name, source, env) {
			return serviceFor(env).validateBlockFlowImplementationSource(name, source);
		},
		graphBlockFromDefinition: function (definition, file, origin, provider, env) {
			return serviceFor(env).graphBlockFromDefinition(definition, file, origin, provider);
		}
	};
}())
