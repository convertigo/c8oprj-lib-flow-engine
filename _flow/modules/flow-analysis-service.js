(function () {
	function create(env) {
		env = env || {};
		var scopeNames = env.scopeNames;
		var destinations = env.destinationContract;
		var intOption = env.intOption;
		var nodeProps = env.nodeProps;
		var nodeOutputPath = env.nodeOutputPath;
		var addUnique = env.addUnique;
		var schemaPaths = env.schemaPaths;
		var joinPath = env.joinPath;
		var readOutputSchema = env.readOutputSchema;
		var normalizeTree = env.normalizeTree;
		var exactTemplateExpression = env.exactTemplateExpression;
		var collectExpressionRefs = env.collectExpressionRefs;
		var inferSchema = env.inferSchema;
		var itemSchema = env.itemSchema;
		var blockCatalog = env.blockCatalog;
		var blockName = env.blockName;
		var nodePath = env.nodePath;
		var raise = env.raise;
		var outputPathsForFlow = env.outputPathsForFlow;
		var flowOutputSchema = env.flowOutputSchema;
		var currentProjectName = env.currentProjectName;
		var mergeSchema = env.mergeSchema;
		var requestableOutputSchema = env.requestableOutputSchema;
		var schemaAtPath = env.schemaAtPath;
		var collectScopeRefs = env.collectScopeRefs;
		var collectTemplateRefs = env.collectTemplateRefs;
		var declaredPropertyOutputSchema = env.declaredPropertyOutputSchema;
		var schemaSummary = env.schemaSummary;
		var expandFlowDefinition = env.expandFlowDefinition;
		var blocksWithFlowHelpers = env.blocksWithFlowHelpers;
		var parseSource = env.parseSource;
		var sourceForFlowRequest = env.sourceForFlowRequest;
		var objectSchema = env.objectSchema;
		var assignSchemaAtPath = env.assignSchemaAtPath;
		var loadProjectEngineDefinition = env.loadProjectEngineDefinition;
		var effectiveConfig = env.effectiveConfig;

		function joinSchemaPath(base, leaf) {
			base = String(base || "");
			leaf = String(leaf || "");
			if (base === "" || leaf === "") {
				return base || leaf;
			}
			return leaf.charAt(0) === "[" ? base + leaf : joinPath(base, leaf);
		}
		var hasSchemaContent = env.hasSchemaContent;
		var activeSlots = env.activeSlots;
		var canonicalFlowDefinition = env.canonicalFlowDefinition;

		function createAnalysisContext(blocks, request, definition) {
			request = request || {};
			definition = definition || {};
			var sourceBlockName = String(request.sourceBlockName || request.blockName || "").trim();
			var sourceBlock = sourceBlockName ? blocks[sourceBlockName] : null;
			var sourceCatalog = sourceBlock ? blockCatalog(sourceBlock) : null;
			var ctx = {
				request: request,
				definition: definition,
				blocks: blocks,
				paths: scopeNames.slice(0),
				reads: [],
				writes: [],
				providers: {},
				schemas: {},
				declaredSchemas: {},
				scopedSchemas: {},
				returnSchemas: [],
				currentSources: [],
				graphBlockStack: [],
				maxGraphBlockAnalysisDepth: intOption(request.maxGraphBlockAnalysisDepth, 32, 1, 200),
				currentNodeInfo: null,
				nodes: [],
				errors: [],
				returnedPathSchemas: sourceCatalog ? returnPathSchemasForSourceBlock(definition, sourceCatalog) : {}
			};
			ctx.props = nodeProps;
			// A canonical source omits a property equal to its declared default and
			// the runtime gives it back; hooks that need the effective value (a
			// defaulted destination, for instance) read it here, as the runtime does.
			ctx.propsWithDefaults = function (node) {
				var props = nodeProps(node);
				var name = blockName(node);
				var declared = (blockCatalog(blocks[name]) || {}).props || {};
				var history = blocks.__flowDefaultsHistory && blocks.__flowDefaultsHistory[name] || {};
				Object.keys(declared).forEach(function (key) {
					var value = Object.prototype.hasOwnProperty.call(history, key) ? history[key] : declared[key] && declared[key]["default"];
					if (props[key] === undefined && value !== undefined) props[key] = normalizeTree(value);
				});
				return props;
			};
			ctx.outputPath = nodeOutputPath;
			function reportType(checked, property) {
				if (checked.status === "compatible") return;
				ctx.errors.push({ severity: checked.status === "incompatible" ? "error" : "warning",
					code: checked.status === "incompatible" ? "VALUE_TYPE_MISMATCH" : "UNKNOWN_VALUE_TYPE", property: property,
					path: ctx.currentNodeInfo && ctx.currentNodeInfo.id || "", block: ctx.currentNodeInfo && ctx.currentNodeInfo.block || "",
					message: checked.issues.map(function (error) { return error.path + " " + error.message; }).join("; ") });
			}
			ctx.declaredSchema = function (path) { return ctx.declaredSchemas[path] || null; };
			ctx.declareSchema = function (path, schema) {
				var destination = destinations.validate(path, Object.assign(destinations.policy(), { required: true }));
				if (!destination.valid) {
					ctx.errors.push({ severity: "error", code: destination.code, property: "path",
						path: ctx.currentNodeInfo && ctx.currentNodeInfo.id || "", block: ctx.currentNodeInfo && ctx.currentNodeInfo.block || "",
						message: "A typed collection needs a destination: " + destination.message,
						hint: "Assign the call (local.items = json.array({ itemType })) or set path." });
					return;
				}
				var checked = env.schemaContract.definition(schema);
				if (!checked.valid) {
					// the check refuses it (validateRequest), as the run would
					ctx.errors.push({ severity: "error", code: "INVALID_SCHEMA", property: "type",
						path: ctx.currentNodeInfo && ctx.currentNodeInfo.id || "", block: ctx.currentNodeInfo && ctx.currentNodeInfo.block || "",
						line: ctx.currentNodeInfo && ctx.currentNodeInfo.line || 0,
						message: "The type of the collection is not a type of the Flow schemas: " + checked.errors.map(function (error) { return error.path + " " + error.message; }).join("; ") });
					return;
				}
				var known = env.schemaContract.compare(schema, schema);
				if (known.status !== "compatible") { reportType(known, "type"); return; }
				if (ctx.declaredSchemas[path]) {
					var same = env.schemaContract.compare(ctx.declaredSchemas[path], schema);
					if (same.status !== "compatible") { reportType(same, "type"); return; }
				}
				// Declarations replace inferred/learned evidence, not the other way round.
				ctx.schemas[path] = normalizeTree(schema);
				ctx.declaredSchemas[path] = normalizeTree(schema);
				ctx.addSchema(path, schema);
			};
			ctx.checkValueType = function (expected, value, property) {
				var dynamic = false;
				function inspect(value) {
					if (typeof value === "string" && env.templateSyntax.hasExpression(value)) dynamic = true;
					else if (value && typeof value === "object") Object.keys(value).forEach(function (key) { inspect(value[key]); });
				}
				inspect(value);
				var checked;
				if (!dynamic && value !== undefined) checked = env.schemaContract.validate(expected, value);
				else {
					var expression = exactTemplateExpression(value), refs = expression ? collectExpressionRefs(expression, []) : [];
					var actual = refs.length === 1 && expression.trim() === refs[0] ? ctx.schemaForPath(refs[0]) : null;
					checked = env.schemaContract.compare(expected, actual || {type:"unknown"});
				}
				reportType(checked, property);
				return checked;
			};
			// Indexes belong to this analysis context, never to shared modules or
			// serialized arrays. Each adder also tolerates hooks replacing a list.
			var addUniquePath = env.createUniqueAdder();
			var addUniqueRead = env.createUniqueAdder();
			var addUniqueWrite = env.createUniqueAdder();
			// The local names given a value by a node: a write, an output, or a path a block publishes (the error of a
			// try, the as of a reader), parent.x of a chunk loop writing the local x of its caller. "*" stands for the
			// whole local scope or a computed name.
			ctx.assignedLocals = {};
			var reading = false;
			function addPath(path) {
				addUniquePath(ctx.paths, path);
				if (!reading && typeof path === "string" && /^(?:local|parent)(?:$|[.\[])/.test(path)) {
					var local = /^(?:local|parent)\.([A-Za-z_$][\w$]*)(?=$|[.\[])/.exec(path);
					ctx.assignedLocals[local ? local[1] : "*"] = true;
				}
			}
			ctx.addPath = addPath;
			ctx.addRead = function (path) {
				addUniqueRead(ctx.reads, path);
				reading = true;
				try {
					ctx.addPath(path);
				} finally {
					reading = false;
				}
			};
			ctx.addWrite = function (path) {
				addUniqueWrite(ctx.writes, path);
				ctx.addPath(path);
				if (ctx.currentNodeInfo && typeof path === "string" && path !== "") {
					ctx.providers[path] = {
						id: ctx.currentNodeInfo.id,
						block: ctx.currentNodeInfo.block,
						path: path
					};
				}
			};
			ctx.addOutputPath = function (property, path) {
				ctx.addWrite(path);
				if (ctx.currentNodeInfo && typeof path === "string" && path !== "") {
					addUnique(ctx.currentNodeInfo.writes, path);
					var exists = false;
					ctx.currentNodeInfo.outputs.forEach(function (output) {
						if (output.property === property && output.path === path) {
							exists = true;
						}
					});
					if (!exists) {
						ctx.currentNodeInfo.outputs.push({
							property: property || "out",
							path: path
						});
					}
				}
			};
			ctx.addSchema = function (basePath, schema) {
				if (typeof basePath !== "string" || basePath === "" || !schema) {
					return;
				}
				var normalized = normalizeTree(schema);
				var declared = ctx.declaredSchemas[basePath];
				if (declared) {
					reportType(env.schemaContract.compare(declared, normalized), basePath);
					normalized = declared;
				}
				if (ctx.returnedPathSchemas && ctx.returnedPathSchemas[basePath]) {
					normalized = mergeGraphBlockSchema(normalized, ctx.returnedPathSchemas[basePath]) || normalized;
				}
				if (!declared && basePath !== "current" && ctx.schemas[basePath]) {
					normalized = mergeSchema(ctx.schemas[basePath], normalized) || normalized;
				}
				ctx.schemas[basePath] = normalized;
				ctx.addPath(basePath);
				if (ctx.currentNodeInfo) {
					ctx.providers[basePath] = {
						id: ctx.currentNodeInfo.id,
						block: ctx.currentNodeInfo.block,
						path: basePath
					};
					(ctx.currentNodeInfo.outputs || []).forEach(function (output) {
						if (output && output.path === basePath) {
							output.schema = schemaSummary(normalized);
						}
					});
				}
				var descendants = schemaPaths(normalized, "");
				if (ctx.addPath === addPath && descendants.length >= 16) {
					addUniquePath.all(ctx.paths, descendants.map(function (path) { return joinSchemaPath(basePath, path); }));
				} else {
					// Preserve a hook's replacement of the path publication method.
					descendants.forEach(function (path) { ctx.addPath(joinSchemaPath(basePath, path)); });
				}
			};
			ctx.schemaForOutput = function (node, property, outPath) {
				return readOutputSchema(request, definition, node, property || "out", outPath || "");
			};
			ctx.schemaForPath = function (path) {
				return schemaForAnalysisPath(ctx, path);
			};
			ctx.schemaForExpression = function (value) {
				if (typeof value !== "string") {
					return ctx.schemaForValue(value);
				}
				var expression = exactTemplateExpression(value) || String(value).trim();
				var indexed = schemaForIndexedPath(ctx, expression);
				if (indexed) {
					return indexed.schema;
				}
				var lengthSchema = schemaForLengthExpression(ctx, expression);
				if (lengthSchema) {
					return lengthSchema;
				}
				var refs = collectExpressionRefs(expression, []);
				if (refs.length === 1 && expression === refs[0]) {
					return schemaForAnalysisPath(ctx, refs[0]);
				}
				return null;
			};
			function hasInlineBlock(value) {
				return value && typeof value === "object" && (value.__flowBlock || Object.keys(value).some(function(key){return hasInlineBlock(value[key]);}));
			}
			function inlineBlockSchema(value) {
				var metadata=value.metadata || {};
				if(metadata.disabled)return {type:"unknown"};
				var parent=ctx.currentNodeInfo, start=ctx.nodes.length;
				var temporary="local.__flow_inline_"+start;
				var snapshot={paths:ctx.paths.slice(),reads:ctx.reads.slice(),writes:ctx.writes.slice(),schemas:cloneMap(ctx.schemas),providers:cloneMap(ctx.providers),declared:cloneMap(ctx.declaredSchemas),returns:ctx.returnSchemas.slice(),assigned:cloneMap(ctx.assignedLocals)};
				var node=Object.assign({block:value.__flowBlock,props:value.properties || {},id:metadata.id || (parent?parent.id:'value')+'.select'+start},metadata,{out:temporary});
				var schema;
				delete ctx.schemas[temporary];delete ctx.declaredSchemas[temporary];
				try {
					analyzeNode(ctx,node);
					schema=ctx.schemaForPath(temporary);
					var info=ctx.nodes[start];
					if(info){
						info.inlineParent=parent?{id:parent.id,block:parent.block}:null;
						(info.inputs || []).forEach(function(input){input.schema=ctx.schemaForPath(input.path);});
						info.writes=info.writes.filter(function(path){return path!==temporary;});
						info.outputs=info.outputs.filter(function(output){return output.path!==temporary;});
					}
				} finally {
					restoreMap(ctx.schemas,snapshot.schemas);restoreMap(ctx.providers,snapshot.providers);restoreMap(ctx.declaredSchemas,snapshot.declared);
					restoreArray(ctx.paths,snapshot.paths);restoreArray(ctx.reads,snapshot.reads);restoreArray(ctx.writes,snapshot.writes);restoreArray(ctx.returnSchemas,snapshot.returns);restoreMap(ctx.assignedLocals,snapshot.assigned);
				}
				if(metadata.out && schema){ctx.addSchema(metadata.out,schema);ctx.addWrite(metadata.out);}
				return schema || {type:"unknown"};
			}
			ctx.schemaForValue = function (value) {
				if (value && typeof value === "object") {
					if(value.__flowBlock)return inlineBlockSchema(value);
					if(hasInlineBlock(value)){
						if(Array.isArray(value)){
							var item=null;value.forEach(function(entry){item=mergeSchema(item,ctx.schemaForValue(entry) || inferSchema(entry));});return {type:'array',items:item || {type:'unknown'}};
						}
						var properties={};Object.keys(value).forEach(function(key){properties[key]=ctx.schemaForValue(value[key]) || inferSchema(value[key]);});return {type:'object',properties:properties};
					}
					return inferSchema(value);
				}
				var expression = exactTemplateExpression(value);
				if (expression) {
					var indexedSchema = schemaForIndexedPath(ctx, expression);
					if (indexedSchema) {
						return indexedSchema.schema;
					}
					var lengthSchema = schemaForLengthExpression(ctx, expression);
					if (lengthSchema) {
						return lengthSchema;
					}
					var refs = collectExpressionRefs(expression, []);
					for (var i = 0; i < refs.length; i++) {
						var schema = schemaForAnalysisPath(ctx, refs[i]);
						if (schema) {
							return schema;
						}
					}
					return null;
				}
				if (typeof value === "string") {
					return { type: "string" };
				}
				if (typeof value === "number") {
					return { type: Math.floor(value) === value ? "integer" : "number" };
				}
				if (typeof value === "boolean") {
					return { type: "boolean" };
				}
				return null;
			};
			ctx.addReturnSchema = function (schema) {
				if (schema) {
					ctx.returnSchemas.push(normalizeTree(schema));
				}
			};
			ctx.itemSchema = itemSchema;
			ctx.configOverrideSchema = function (node) {
				return configOverrideSchema(ctx, node);
			};
			ctx.schemaForItems = function (path) {
				if (typeof path !== "string" || path === "") {
					return null;
				}
				return ctx.schemaForExpression(path);
			};
			ctx.itemSchemaFor = function (path) {
				return itemSchema(ctx.schemaForItems(path));
			};
			ctx.addSameSchema = function (outPath, sourcePath) {
				if (typeof outPath !== "string" || outPath === "" || typeof sourcePath !== "string" || sourcePath === "") {
					return;
				}
				var schema = ctx.schemaForExpression(sourcePath);
				if (schema) {
					ctx.addSchema(outPath, schema);
				}
			};
			ctx.addArraySchema = function (outPath, item) {
				if (typeof outPath === "string" && outPath !== "" && item) {
					ctx.addSchema(outPath, {
						type: "array",
						items: normalizeTree(item)
					});
				}
			};
			ctx.withCurrentSchema = function (schema, callback) {
				if (!schema) {
					return callback();
				}
				var hadCurrent = Object.prototype.hasOwnProperty.call(ctx.schemas, "current");
				var previousCurrent = ctx.schemas.current;
				ctx.currentSources.push({
					path: "current",
					schema: schema
				});
				ctx.addSchema("current", schema);
				try {
					return callback();
				} finally {
					ctx.currentSources.pop();
					if (hadCurrent) {
						ctx.schemas.current = previousCurrent;
					} else {
						delete ctx.schemas.current;
					}
				}
			};
			ctx.inferSchema = inferSchema;
			ctx.sourceForPath = function (path) {
				return sourceForPath(ctx, path);
			};
			ctx.withCurrentSource = function (source, callback) {
				ctx.currentSources.push(source || {});
				if (source && source.schema) {
					ctx.addSchema("current", source.schema);
				}
				try {
					return callback();
				} finally {
					ctx.currentSources.pop();
				}
			};
			ctx.withScopedSchema = function (basePath, schema, callback) {
				if (!schema) {
					return callback();
				}
				var hadSchema = Object.prototype.hasOwnProperty.call(ctx.schemas, basePath);
				var previousSchema = ctx.schemas[basePath];
				var hadScoped = Object.prototype.hasOwnProperty.call(ctx.scopedSchemas, basePath);
				var previousScoped = ctx.scopedSchemas[basePath];
				var scoped = hadSchema ? mergeSchema(previousSchema, schema) || schema : schema;
				ctx.scopedSchemas[basePath] = scoped;
				ctx.addSchema(basePath, scoped);
				try {
					return callback();
				} finally {
					if (hadSchema) {
						ctx.schemas[basePath] = previousSchema;
					} else {
						delete ctx.schemas[basePath];
					}
					if (hadScoped) {
						ctx.scopedSchemas[basePath] = previousScoped;
					} else {
						delete ctx.scopedSchemas[basePath];
					}
				}
			};
			function cloneMap(map) {
				var out = {};
				Object.keys(map || {}).forEach(function (key) {
					out[key] = map[key];
				});
				return out;
			}
			function restoreMap(target, snapshot) {
				Object.keys(target || {}).forEach(function (key) {
					delete target[key];
				});
				Object.keys(snapshot || {}).forEach(function (key) {
					target[key] = snapshot[key];
				});
			}
			function restoreArray(target, snapshot) {
				target.length = 0;
				(snapshot || []).forEach(function (value) {
					target.push(value);
				});
			}
			function graphBlockOutputPaths(node, catalog) {
				var props = ctx.props(node);
				var out = [];
				var route = ctx.outputPath(node);
				if (route) out.push(route);
				Object.keys(props || {}).forEach(function (key) {
					var descriptor = catalog && catalog.props && catalog.props[key] || {};
					var kind = descriptor.kind || "";
					var mode = descriptor.mode || "";
					if (kind === "path" && mode === "write") {
						var value = props[key];
						if (typeof value === "string" && value !== "") {
							addUnique(out, value);
						}
					}
				});
				return out;
			}
			function directReturnedPath(value) {
				if (typeof value !== "string") {
					return "";
				}
				var expression = exactTemplateExpression(value) || String(value).trim();
				var refs = collectExpressionRefs(expression, []);
				return refs.length === 1 && expression === refs[0] ? refs[0] : "";
			}
			function returnPathSchemasForSourceBlock(definition, catalog) {
				var schema = declaredPropertyOutputSchema(catalog, "out");
				var out = {};
				if (!schema) {
					return out;
				}
				function visit(nodes) {
					(nodes || []).forEach(function (node) {
						if (!node) {
							return;
						}
						if (blockName(node) === "return") {
							var path = directReturnedPath(nodeProps(node).value);
							if (path) {
								out[path] = schema;
							}
						}
						["nodes", "do", "then", "else", "fields"].forEach(function (slot) {
							visit(node[slot] || []);
						});
					});
				}
				visit(definition.nodes || []);
				return out;
			}
			function graphBlockResultSchema(snapshot) {
				var schemas = {};
				Object.keys(ctx.schemas || {}).forEach(function (path) {
					if (pathExtends(path, "result")) {
						schemas[path] = ctx.schemas[path];
					}
				});
				var writes = (ctx.writes || []).filter(function (path) {
					return pathExtends(path, "result");
				});
				var returnSchemas = (ctx.returnSchemas || []).slice((snapshot.returnSchemas || []).length);
				return resultSchemaFromAnalysis({
					schemas: schemas,
					writes: writes,
					returnSchemas: returnSchemas
				});
			}
			function schemaTypeName(schema) {
				if (schema && typeof schema === "object" && schema.type) {
					return String(schema.type);
				}
				return typeof schema === "string" ? schema : "";
			}
			function mergeGraphBlockSchema(existing, inferred) {
				if (!existing) {
					return inferred;
				}
				if (!inferred) {
					return existing;
				}
				existing = normalizeTree(existing);
				inferred = normalizeTree(inferred);
				return mergeGraphBlockSchemaPlain(existing, inferred);
			}
			// The boundary above owns both normalized copies; recursive merges create
			// new containers and can safely read those copies without cloning subtrees.
			function mergeGraphBlockSchemaPlain(existing, inferred) {
				if (!existing) return inferred;
				if (!inferred) return existing;
				var existingType = schemaTypeName(existing);
				var inferredType = schemaTypeName(inferred);
				if (existingType === "unknown") {
					return inferred;
				}
				if (inferredType === "unknown") {
					return existing;
				}
				if (existingType && inferredType && existingType !== inferredType) {
					return existing;
				}
				if ((existingType === "object" || existing.properties) && (inferredType === "object" || inferred.properties)) {
					var properties = {};
					Object.keys(existing.properties || {}).forEach(function (key) {
						properties[key] = existing.properties[key];
					});
					Object.keys(inferred.properties || {}).forEach(function (key) {
						properties[key] = mergeGraphBlockSchemaPlain(properties[key], inferred.properties[key]);
					});
					return { type: "object", properties: properties };
				}
				if (existingType === "array" && inferredType === "array") {
					return {
						type: "array",
						items: mergeGraphBlockSchemaPlain(existing.items, inferred.items) || { type: "unknown" }
					};
				}
				return existing;
			}
			function applyGraphBlockResultSchema(node, catalog, schema) {
				if (!ctx.currentNodeInfo || !schema) {
					return;
				}
				graphBlockOutputPaths(node, catalog).forEach(function (outPath) {
					var existing = ctx.schemaForPath(outPath);
					ctx.addSchema(outPath, mergeGraphBlockSchema(existing, schema));
				});
			}
			ctx.withGraphBlock = function (node, block, callback) {
				var catalog = blockCatalog(block);
				var props = ctx.props(node);
				var graphName = String(block && block.name || blockName(node) || "");
				ctx.graphBlockStack = ctx.graphBlockStack || [];
				var stack = ctx.graphBlockStack;
				if (graphName && stack.indexOf(graphName) !== -1) {
					var recursiveStack = stack.concat([graphName]);
					ctx.errors.push({
						severity: "warning",
						code: "RECURSIVE_GRAPH_BLOCK_ANALYSIS_SKIPPED",
						block: graphName,
						path: nodePath(node),
						stack: recursiveStack,
						message: "Skipped recursive analysis for composite Flow block " + graphName + ".",
						hint: "Declared outputs are still used; runtime recursion is allowed but tree/schema introspection stops at this reference."
					});
					return undefined;
				}
				var maxDepth = Number(ctx.maxGraphBlockAnalysisDepth || 32);
				if (stack.length >= maxDepth) {
					ctx.errors.push({
						severity: "warning",
						code: "GRAPH_BLOCK_ANALYSIS_DEPTH_LIMIT",
						block: graphName,
						path: nodePath(node),
						stack: stack.concat([graphName]),
						message: "Skipped composite Flow block analysis after " + maxDepth + " nested block calls.",
						hint: "Increase maxGraphBlockAnalysisDepth only for debugging; production introspection should stay bounded."
					});
					return undefined;
				}
				var snapshot = {
					declaredSchemas: ctx.declaredSchemas,
					paths: ctx.paths.slice(0),
					reads: ctx.reads.slice(0),
					writes: ctx.writes.slice(0),
					providers: cloneMap(ctx.providers),
					schemas: cloneMap(ctx.schemas),
					scopedSchemas: cloneMap(ctx.scopedSchemas),
					returnSchemas: ctx.returnSchemas.slice(0),
					currentSources: ctx.currentSources.slice(0),
					assignedLocals: cloneMap(ctx.assignedLocals)
				};
				ctx.declaredSchemas = {};
				ctx.addPath("input");
				ctx.addPath("local");
				Object.keys(catalog.props || {}).forEach(function (key) {
					var descriptor = catalog.props[key] || {};
					var value = props[key] === undefined ? descriptor["default"] : props[key];
					var schema = null;
					if (descriptor.kind === "expression" && typeof value === "string") {
						schema = ctx.schemaForPath(value);
					} else {
						schema = ctx.schemaForValue(value);
					}
					if (!schema && descriptor.type) {
						schema = { type: String(descriptor.type) };
					}
					if (schema) {
						ctx.addSchema("input." + key, schema);
					} else {
						ctx.addPath("input." + key);
					}
				});
				if (graphName) {
					stack.push(graphName);
				}
				var result;
				var outputSchema = null;
				try {
					result = callback();
					outputSchema = graphBlockResultSchema(snapshot);
				} finally {
					ctx.declaredSchemas = snapshot.declaredSchemas;
					restoreArray(ctx.paths, snapshot.paths);
					restoreArray(ctx.reads, snapshot.reads);
					restoreArray(ctx.writes, snapshot.writes);
					restoreMap(ctx.providers, snapshot.providers);
					restoreMap(ctx.schemas, snapshot.schemas);
					restoreMap(ctx.scopedSchemas, snapshot.scopedSchemas);
					restoreArray(ctx.returnSchemas, snapshot.returnSchemas);
					restoreArray(ctx.currentSources, snapshot.currentSources);
					restoreMap(ctx.assignedLocals, snapshot.assignedLocals);
					if (graphName) {
						stack.pop();
					}
				}
				applyGraphBlockResultSchema(node, catalog, outputSchema);
				return result;
			};
			ctx.visitNodes = function (nodes) {
				analyzeNodes(ctx, nodes);
			};
			// the steps written in the slots of a node, which are steps of the Flow
			ctx.visitSlots = function (node, catalog) {
				activeSlots(node, catalog).forEach(function (slot) { analyzeNodes(ctx, slot.nodes); });
			};
			ctx.flowOutputPaths = function (name) {
				return outputPathsForFlow(name);
			};
			ctx.flowOutputSchema = function (name) {
				return flowOutputSchema(name);
			};
			ctx.currentProjectName = function () {
				return currentProjectName(request);
			};
			ctx.mergeSchema = mergeSchema;
			ctx.requestableOutputSchema = request.allowRequestableSchema === false
				? function () { return null; }
				: requestableOutputSchema;
			if (!sourceBlock) {
				addInputDefinitionSchemas(ctx, definition);
			}
			addEffectiveConfigSchemas(ctx, request, definition);
			if (sourceBlock) {
				ctx.addPath("input");
				Object.keys(sourceCatalog.props || {}).forEach(function (key) {
					var descriptor = sourceCatalog.props[key] || {};
					var schema = descriptor.type ? { type: String(descriptor.type) } : null;
					if (!schema && descriptor.kind === "array") {
						schema = { type: "array" };
					}
					if (schema) {
						ctx.addSchema("input." + key, schema);
					} else {
						ctx.addPath("input." + key);
					}
				});
			}
			ctx.raise = raise;
			return ctx;
		}

		function inputDefinitionsFromDefinition(definition) {
			var meta = definition && (definition.flow || definition._flow) || {};
			var inputs = meta.inputs || meta.input || definition && (definition.inputs || definition.input) || {};
			return inputs && typeof inputs === "object" ? normalizeTree(inputs) : {};
		}

		function schemaFromInputDefinition(definition) {
			definition = normalizeTree(definition || {});
			if (definition.schema && typeof definition.schema === "object") {
				return normalizeTree(definition.schema);
			}
			var schema = {};
			["type", "properties", "items", "additionalProperties"].forEach(function (key) {
				if (definition[key] !== undefined) {
					schema[key] = definition[key];
				}
			});
			if (Object.keys(schema).length) {
				return normalizeTree(schema);
			}
			return definition["default"] !== undefined ? inferSchema(definition["default"]) : null;
		}

		function addInputDefinitionSchemas(ctx, definition) {
			var inputDefinitions = inputDefinitionsFromDefinition(definition);
			var inputProperties = {};
			Object.keys(inputDefinitions || {}).forEach(function (key) {
				var schema = schemaFromInputDefinition(inputDefinitions[key]);
				if (schema) {
					inputProperties[key] = schema;
					ctx.addSchema("input." + key, schema);
				} else {
					ctx.addPath("input." + key);
				}
			});
			if (Object.keys(inputProperties).length) {
				ctx.addSchema("input", {
					type: "object",
					properties: inputProperties
				});
			}
		}

		function addEffectiveConfigSchemas(ctx, request, definition) {
			var config = {};
			if (typeof effectiveConfig === "function") {
				var projectEngine = typeof loadProjectEngineDefinition === "function" ? loadProjectEngineDefinition() : {};
				config = effectiveConfig(request || {}, definition || {}, projectEngine || {}) || {};
			} else if (request && request.config && typeof request.config === "object") {
				config = request.config;
			}
			if (config && typeof config === "object" && Object.keys(config).length) {
				ctx.addSchema("config", inferSchema(config));
			} else {
				ctx.addPath("config");
			}
		}

		function cloneSource(source) {
			if (!source) {
				return null;
			}
			var out = {};
			["id", "block", "path", "sourcePath"].forEach(function (key) {
				if (source[key] !== undefined && source[key] !== null && source[key] !== "") {
					out[key] = source[key];
				}
			});
			return Object.keys(out).length === 0 ? null : out;
		}

		function sourceForPath(ctx, path) {
			if (typeof path !== "string" || path === "") {
				return null;
			}
			if (pathExtends(path, "current")) {
				var current = ctx.currentSources.length === 0 ? null : ctx.currentSources[ctx.currentSources.length - 1];
				if (current) {
					var cloned = cloneSource(current);
					if (cloned) {
						cloned.sourcePath = path;
						return cloned;
					}
				}
				return null;
			}
			if (ctx.providers[path]) {
				return cloneSource(ctx.providers[path]);
			}
			var best = "";
			Object.keys(ctx.providers).forEach(function (providerPath) {
				if (pathExtends(path, providerPath) && providerPath.length > best.length) {
					best = providerPath;
				}
			});
			if (best) {
				var source = cloneSource(ctx.providers[best]);
				if (source) {
					source.path = best;
					source.sourcePath = path;
				}
				return source;
			}
			return null;
		}

		function pathExtends(path, basePath) {
			return path === basePath || path.indexOf(basePath + ".") === 0 || path.indexOf(basePath + "[") === 0;
		}

		function pathRemainder(path, basePath) {
			if (path === basePath) {
				return "";
			}
			var next = String(path).charAt(String(basePath).length);
			return next === "." ? String(path).substring(String(basePath).length + 1) : String(path).substring(String(basePath).length);
		}

		function schemaForSchemasPath(schemas, path) {
			// Only prefixes ending at a path boundary can match; do not scan every
			// other schema collected by the analysis for each input property.
			var basePath = path;
			while (basePath) {
				if (schemas && Object.prototype.propertyIsEnumerable.call(schemas, basePath)) {
					return schemaAtPath(schemas[basePath], pathRemainder(path, basePath));
				}
				var boundary = Math.max(basePath.lastIndexOf("."), basePath.lastIndexOf("["));
				if (boundary < 0) break;
				basePath = basePath.substring(0, boundary);
			}
			return null;
		}

		function schemaForAnalysisPath(ctx, path) {
			return schemaForSchemasPath(ctx.schemas, path);
		}

		// The schema of a path read through indexes: local.page.rows[0], rows[rows.length - 1], rows.at(-1),
		// byId[input.id], row["display name"]. The references of the expression stop at the first bracket, so the
		// schema of the list itself used to be given for its element (local.first = local.page.rows[0] typed array).
		// { schema } (null when unknown) for such a path, undefined for any other expression.
		function schemaForIndexedPath(ctx, expression) {
			var text = String(expression || "").trim();
			var head = /^(?:request|input|config|local|result|trace|current|parent)(?:\.[A-Za-z_$][\w$]*)*/.exec(text);
			if (!head || head[0].length === text.length || "[.".indexOf(text.charAt(head[0].length)) === -1) {
				return undefined;
			}
			var schema = schemaForAnalysisPath(ctx, head[0]);
			var indexed = false;
			var i = head[0].length;
			while (i < text.length) {
				var rest = text.substring(i);
				var at = /^\.at\(\s*-?\d+\s*\)/.exec(rest);
				var member = /^\.([A-Za-z_$][\w$]*)/.exec(rest);
				if (at) {
					schema = elementSchema(schema);
					indexed = true;
					i += at[0].length;
				} else if (member) {
					schema = member[1] === "length" && schema && (schema.type === "array" || schema.type === "string")
						? { type: "integer" } : schemaAtPath(schema, member[1]);
					i += member[0].length;
				} else if (rest.charAt(0) === "[") {
					var end = closingBracket(text, i);
					if (end < 0) {
						return undefined;
					}
					var inner = text.substring(i + 1, end).trim();
					var quoted = /^(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')$/.exec(inner);
					schema = quoted && !(schema && schema.type === "array")
						? schemaAtPath(schema, quoted[1] !== undefined ? quoted[1] : quoted[2]) : elementSchema(schema);
					indexed = true;
					i = end + 1;
				} else {
					return undefined;
				}
			}
			return indexed ? { schema: schema || null } : undefined;
		}

		// The element of a list, or the value of a map (additionalProperties); null when unknown.
		function elementSchema(schema) {
			if (!schema) {
				return null;
			}
			if (schema.type === "array") {
				return schema.items || null;
			}
			if (schema.type === "string") {
				return { type: "string" };
			}
			return schema.additionalProperties && typeof schema.additionalProperties === "object" ? schema.additionalProperties : null;
		}

		function closingBracket(text, open) {
			var depth = 0, quote = "";
			for (var i = open; i < text.length; i++) {
				var ch = text.charAt(i);
				if (quote) {
					if (ch === "\\") i++;
					else if (ch === quote) quote = "";
				} else if (ch === "\"" || ch === "'" || ch === "`") {
					quote = ch;
				} else if (ch === "[") {
					depth++;
				} else if (ch === "]" && --depth === 0) {
					return i;
				}
			}
			return -1;
		}

		function schemaForLengthExpression(ctx, expression) {
			expression = String(expression || "").trim();
			var path = "";
			var property = expression.match(/^(.+)\.length$/);
			if (property) {
				path = String(property[1] || "").trim();
			} else {
				var call = expression.match(/^(?:length|list\.length)\(\s*([^)]+?)\s*\)$/);
				path = call ? String(call[1] || "").trim() : "";
			}
			if (!path) {
				return null;
			}
			var refs = collectExpressionRefs(path, []);
			if (refs.length !== 1 || refs[0] !== path) {
				return null;
			}
			var schema = schemaForAnalysisPath(ctx, path);
			var type = schema && (schema.type || (schema.properties ? "object" : ""));
			return type === "array" || type === "string" ? { type: "integer" } : null;
		}

		function childGroups(node) {
			var groups = [];
			["nodes", "do", "then", "else"].forEach(function (key) {
				if (node[key]) {
					groups.push({
						name: key,
						count: (node[key] || []).length
					});
				}
			});
			return groups;
		}

		function analyzeProps(ctx, props, catalog, node) {
			var reads = [];
			var writes = [];
			var inputs = [];
			var outputs = [];
			var valid = true;
			function output(property, path) {
				var checked = destinations.validate(path);
				if (!checked.valid) {
					valid = false;
					ctx.errors.push({ severity: "error", code: checked.code, property: property,
						path: nodePath(node), block: blockName(node), message: checked.message });
					return;
				}
				if (typeof path !== "string" || !path) return;
				addUnique(writes, path);
				ctx.addOutputPath(property, path);
				var entry = { property: property, path: path };
				var schema = declaredPropertyOutputSchema(catalog, property === "$$out" ? "out" : property);
				if (schema) {
					ctx.addSchema(path, schema);
					entry.schema = schemaSummary(schema);
				}
				outputs.push(entry);
			}
			destinations.entries(catalog, props, ctx.outputPath(node)).forEach(function (entry) {
				output(entry.property, entry.value);
			});
			function isExactRefValue(value, path) {
				if (typeof value !== "string") {
					return false;
				}
				var text = String(value || "").trim();
				return text === path || exactTemplateExpression(text) === path;
			}
			Object.keys(props).forEach(function (key) {
				var value = props[key];
				var descriptor = catalog.props && !Object.prototype.toString.call(catalog.props).match(/Array/) ?
					catalog.props[key] || {} : {};
				var kind = descriptor.kind || "";
				if (destinations.isWriteProperty(catalog, key)) {
					return;
				}
				var refs = [];
				if (kind === "path") {
					collectScopeRefs(value, refs);
				} else if (kind === "expression") {
					collectExpressionRefs(value, refs);
				} else if (kind === "template") {
					collectTemplateRefs(value, refs);
				} else if (kind === "value") {
					collectTemplateRefs(value, refs);
				} else if (kind === "literal" || kind === "text" || kind === "schema" || kind === "secret") {
					refs = [];
				} else {
					collectScopeRefs(value, refs);
				}
				refs.forEach(function (path) {
					addUnique(reads, path);
					ctx.addRead(path);
						inputs.push({
							property: key,
							path: path,
							exactRef: isExactRefValue(value, path),
							propertyValueType: Object.prototype.toString.call(value) === "[object Array]"
								? "array"
								: value && typeof value === "object" ? "object" : typeof value,
							source: ctx.sourceForPath(path)
						});
					});
			});
			return {
				valid: valid,
				reads: reads,
				writes: writes,
				inputs: inputs,
				outputs: outputs
			};
		}

		function analyzeNode(ctx, node) {
			if (!node || node.disabled) {
				return;
			}
			var name = blockName(node);
			var block = ctx.blocks[name];
			if (!block) {
				raise("UNKNOWN_BLOCK", "Unknown Flow block: " + name, node, "Use flow-catalog or blockList to list supported blocks.");
			}
			var props = ctx.props(node);
			if (env.validateBlockDependencies) env.validateBlockDependencies(ctx, name, node);
			var catalog = blockCatalog(block);
			var info = {
				id: nodePath(node),
				block: name,
				line: node.__flowScriptLine || 0,
				properties: Object.keys(props),
				reads: [],
				writes: [],
				inputs: [],
				outputs: [],
				children: childGroups(node)
			};
			var previousNodeInfo = ctx.currentNodeInfo;
			ctx.currentNodeInfo = info;
			try {
				var effects = analyzeProps(ctx, props, catalog, node);
				info.reads = effects.reads;
				info.writes = effects.writes;
				info.inputs = effects.inputs;
				info.outputs = effects.outputs;
				ctx.nodes.push(info);
				if (env.observeAnalysisBlock) env.observeAnalysisBlock(block);
				if (effects.valid && typeof block.analyze === "function") {
					block.analyze(ctx, node);
				}
			} finally {
				ctx.currentNodeInfo = previousNodeInfo;
			}
		}

		function analyzeNodes(ctx, nodes) {
			(nodes || []).forEach(function (node) {
				analyzeNode(ctx, node);
			});
		}

		function analyzeFlowSource(blocks, flowSource, request) {
			var args = Object.assign({}, request || {}, {
				flowSource: flowSource
			});
			var definition = parseSource(sourceForFlowRequest(args, blocks));
			return analyzeFlowDefinition(blocks, definition, request);
		}

		function analyzeFlowDefinition(blocks, definition, request) {
			var activeBlocks = blocksWithFlowHelpers ? blocksWithFlowHelpers(blocks, definition) : blocks;
			definition = expandFlowDefinition(activeBlocks, definition, { authoring: true });
			var ctx = createAnalysisContext(activeBlocks, request || {}, definition);
			ctx.visitNodes(definition.nodes || []);
			var analysis = {
				ok: true,
				version: definition.version || 1,
				paths: ctx.paths,
				reads: ctx.reads,
				writes: ctx.writes,
				nodes: ctx.nodes,
				schemas: ctx.schemas,
				returnSchemas: ctx.returnSchemas,
				errors: ctx.errors
			};
			var unassigned = unassignedLocalReads(ctx);
			if (unassigned.length) {
				analysis.unassignedLocals = unassigned;
			}
			return analysis;
		}

		// The local names the Flow reads but no node gives a value, wherever they are in the Flow (a loop reads a
		// name before the step that assigns it): {name, path, assigned}, assigned being the local names it gives.
		function unassignedLocalReads(ctx) {
			var assigned = ctx.assignedLocals || {};
			if (assigned["*"]) {
				return [];
			}
			var out = [];
			var seen = {};
			(ctx.reads || []).forEach(function (path) {
				var local = typeof path === "string" ? /^local\.([A-Za-z_$][\w$]*)(?=$|[.\[])/.exec(path) : null;
				if (!local || assigned[local[1]] || seen[local[1]]) {
					return;
				}
				seen[local[1]] = true;
				out.push({ name: local[1], path: path });
			});
			if (out.length) {
				var names = Object.keys(assigned);
				out.forEach(function (entry) {
					entry.assigned = names;
				});
			}
			return out;
		}

		function resultSchemaFromAnalysis(analysis) {
			if (analysis.returnSchemas && analysis.returnSchemas.length > 0) {
				var returned = null;
				analysis.returnSchemas.forEach(function (schema) {
					returned = mergeSchema(returned, schema) || schema;
				});
				return returned;
			}
			var result = { type: "object", properties: {} };
			Object.keys(analysis.schemas || {}).forEach(function (path) {
				if (path === "result") {
					result = mergeSchema(result, objectSchema(analysis.schemas[path])) || result;
				} else if (path.indexOf("result.") === 0) {
					assignSchemaAtPath(result, path.substring("result.".length), analysis.schemas[path]);
				}
			});
			(analysis.writes || []).forEach(function (path) {
				if (path.indexOf("result.") === 0 && !schemaAtPath(result, path.substring("result.".length))) {
					assignSchemaAtPath(result, path.substring("result.".length), { type: "unknown" });
				}
			});
			return hasSchemaContent(result) ? result : null;
		}

		function hasChildSlots(catalog) {
			if (!catalog) return false;
			var slots = catalog.slots !== undefined ? catalog.slots : catalog.children;
			return Array.isArray(slots) && slots.length > 0;
		}

		function analyzeNodeShallow(ctx, node, path) {
			if (!node || node.disabled) {
				return null;
			}
			var name = blockName(node);
			var block = ctx.blocks[name];
			if (!block) {
				raise("UNKNOWN_BLOCK", "Unknown Flow block: " + name, node, "Use flow-catalog or blockList to list supported blocks.");
			}
			var props = ctx.props(node);
			if (env.validateBlockDependencies) env.validateBlockDependencies(ctx, name, node);
			var catalog = blockCatalog(block);
			var info = {
				id: nodePath(node),
				path: path || "",
				block: name,
				line: node.__flowScriptLine || 0,
				properties: Object.keys(props),
				reads: [],
				writes: [],
				inputs: [],
				outputs: [],
				children: childGroups(node)
			};
			var previousNodeInfo = ctx.currentNodeInfo;
			ctx.currentNodeInfo = info;
			try {
				var effects = analyzeProps(ctx, props, catalog, node);
				info.reads = effects.reads;
				info.writes = effects.writes;
				info.inputs = effects.inputs;
				info.outputs = effects.outputs;
				ctx.nodes.push(info);
				if (env.observeAnalysisBlock) env.observeAnalysisBlock(block);
				if (effects.valid && hasChildSlots(catalog) && typeof block.analyzeShallow === "function") {
					block.analyzeShallow(ctx, node);
				} else if (effects.valid && !hasChildSlots(catalog) && typeof block.analyze === "function") {
					block.analyze(ctx, node);
				}
			} finally {
				ctx.currentNodeInfo = previousNodeInfo;
			}
			return info;
		}

		function contextTargetValue(request) {
			return request.node || request.nodeId || request.id || "";
		}

		function currentContextSource(ctx) {
			if (!ctx || !ctx.currentSources || ctx.currentSources.length === 0) {
				return null;
			}
			return cloneSource(ctx.currentSources[ctx.currentSources.length - 1]);
		}

		function cloneScopedSchemas(ctx) {
			var out = {};
			Object.keys(ctx && ctx.scopedSchemas || {}).forEach(function (key) {
				out[key] = normalizeTree(ctx.scopedSchemas[key]);
			});
			return out;
		}

		function configOverrideValueSchema(ctx, value) {
			if (value && typeof value === "object") {
				if (Object.prototype.toString.call(value) === "[object Array]") {
					var item = null;
					value.forEach(function (entry) {
						item = mergeSchema(item, configOverrideValueSchema(ctx, entry)) || item;
					});
					return { type: "array", items: item || { type: "unknown" } };
				}
				var properties = {};
				Object.keys(value).forEach(function (key) {
					properties[key] = configOverrideValueSchema(ctx, value[key]) || { type: "unknown" };
				});
				return { type: "object", properties: properties };
			}
			return ctx.schemaForValue(value);
		}

		function configOverrideSchema(ctx, node) {
			if (blockName(node) !== "config.use") {
				return null;
			}
			var props = ctx.props(node);
			var overrides = normalizeTree(props.overrides || {});
			if (!overrides || typeof overrides !== "object" ||
					Object.prototype.toString.call(overrides) === "[object Array]") {
				return null;
			}
			return configOverrideValueSchema(ctx, overrides);
		}

		function matchesContextTarget(request, node, path) {
			var target = String(contextTargetValue(request) || "");
			var targetPath = String(request.path || request.nodePath || "");
			if (targetPath && targetPath === path) {
				return true;
			}
			if (!target) {
				return false;
			}
			return target === String(node && node.id || "") ||
				target === String(node && node.uid || "") ||
				target === String(node && node.name || "") ||
				target === nodePath(node) ||
				target === path;
		}

		function currentSourceForSlot(ctx, node, slot) {
			var current = String(slot && slot.current || "");
			if (!current) {
				return null;
			}
			if (current === "item") {
				return currentItemSource(ctx, node, slot.sourceProperty || slot.relativeTo || "items");
			}
			if (current === "error") {
				return {
					path: "error",
					schema: {
						type: "object",
						properties: {
							code: { type: "string" },
							message: { type: "string" },
							details: { type: "object" }
						}
					}
				};
			}
			return { path: current };
		}

		function currentItemSource(ctx, node, sourceProperty) {
			var props = ctx.props(node);
			var sourceKey = String(sourceProperty || "items");
			var items = props[sourceKey];
			if ((items === undefined || items === null || items === "") && sourceKey === "items") {
				items = props["in"];
			}
			var source = ctx.sourceForPath && typeof items === "string" ? ctx.sourceForPath(items) : null;
			source = source || { path: items };
			var currentSchema = ctx.schemaForPath && typeof items === "string" ? ctx.schemaForPath(items) : null;
			currentSchema = ctx.itemSchema ? ctx.itemSchema(currentSchema) : currentSchema;
			if (currentSchema) {
				source.schema = currentSchema;
			}
			return source;
		}

		function currentSourceForProperty(ctx, node, property) {
			if (!property) {
				return null;
			}
			var attribute = propertyAttribute(property);
			if (attribute.namespace === "engine") return null;
			property = attribute.name;
			var block = ctx.blocks[blockName(node)];
			var descriptor = blockCatalog(block);
			var prop = descriptor && descriptor.props && descriptor.props[property];
			var current = String(prop && prop.current || "");
			if (current === "item") {
				return currentItemSource(ctx, node, prop.sourceProperty || prop.relativeTo || "items");
			}
			return current ? { path: current } : null;
		}

		// The scopes of a slot of forEachChunk: chunk (acc and value for Reduce), and parent, the local of the caller,
		// writable there. They are offered only to a target inside the slot.
		function withIterationScope(ctx, node, slotName, callback) {
			var before = ctx.paths.length, added = [];
			function add(path, schema) {
				if (ctx.paths.indexOf(path) === -1) added.push(path);
				ctx.addPath(path);
				if (schema) ctx.addSchema(path, schema);
			}
			ctx.paths.slice(0, before).forEach(function (path) {
				if (path.indexOf("local.") === 0) add("parent." + path.slice(6), ctx.schemas[path]);
			});
			if (slotName === "reduce") {
				add("acc"); add("value");
			} else {
				var props = ctx.props(node);
				var sourceSchema = ctx.schemaForPath && typeof props.source === "string" ? ctx.schemaForPath(props.source) : null;
				var items = sourceSchema && ctx.itemSchema ? ctx.itemSchema(sourceSchema) : null;
				add("chunk.rows", {type: "array", items: items || {type: "object"}});
				add("chunk.index", {type: "integer"});
				add("chunk.last", {type: "boolean"});
			}
			ctx.iterationDepth = (ctx.iterationDepth || 0) + 1;
			var result;
			try {
				result = callback();
			} finally {
				ctx.iterationDepth--;
			}
			if (result && result.found) {
				result.iteration = true;
				// with parallel, parent (of the nearest loop) and result (of any enclosing loop) are read-only in the slots
				var parallel = Number(ctx.props(node).parallel) > 1;
				if (result.parallelParent === undefined) result.parallelParent = parallel;
				if (parallel) result.parallelResult = true;
			} else {
				for (var i = ctx.paths.length - 1; i >= 0; i--) if (added.indexOf(ctx.paths[i]) !== -1) ctx.paths.splice(i, 1);
				added.forEach(function (path) { delete ctx.schemas[path]; });
			}
			return result;
		}

		function contextResultForTarget(ctx, node, request, path) {
			var propertySource = currentSourceForProperty(ctx, node, request.property);
			if (propertySource) {
				return ctx.withCurrentSource(propertySource, function () {
					ctx.addPath("current");
					return {
						found: true,
						node: node,
						path: path,
						currentSource: currentContextSource(ctx),
						scopedSchemas: cloneScopedSchemas(ctx)
					};
				});
			}
			return {
				found: true,
				node: node,
				path: path,
				currentSource: currentContextSource(ctx),
				scopedSchemas: cloneScopedSchemas(ctx)
			};
		}

		function contextWalkNodes(ctx, nodes, request, path) {
			nodes = nodes || [];
			for (var i = 0; i < nodes.length; i++) {
				var node = nodes[i];
				var nodeListPath = path + "[" + i + "]";
				var targetHere = matchesContextTarget(request, node, nodeListPath);
				var position = String(request.position || "before");
				if (targetHere && position !== "after") {
					return contextResultForTarget(ctx, node, request, nodeListPath);
				}
				var name = blockName(node);
				var block = ctx.blocks[name];
				var catalog = blockCatalog(block);
				analyzeNodeShallow(ctx, node, nodeListPath);
				function walkSlots() {
					var slots = activeSlots(node, catalog);
					for (var slotIndex = 0; slotIndex < slots.length; slotIndex++) {
						var slot = slots[slotIndex];
						var childPath = nodeListPath + "." + slot.name;
						var childResult;
						var currentSource = currentSourceForSlot(ctx, node, slot);
						if (currentSource) {
							childResult = ctx.withCurrentSource(currentSource, function () {
								ctx.addPath("current");
								return contextWalkNodes(ctx, slot.nodes || [], request, childPath);
							});
						} else if (name === "file.forEachLine" && slot.name === "nodes") {
							childResult = ctx.withCurrentSource({ path: "file.line", schema: { type: "string" } }, function () {
								ctx.addPath("current");
								return contextWalkNodes(ctx, slot.nodes || [], request, childPath);
							});
						} else if (name === "config.use" && slot.name === "then") {
							childResult = ctx.withScopedSchema("config", configOverrideSchema(ctx, node), function () {
								return contextWalkNodes(ctx, slot.nodes || [], request, childPath);
							});
						} else if (name === "forEachChunk" && (slot.name === "each" || slot.name === "reduce")) {
							childResult = withIterationScope(ctx, node, slot.name, function () {
								return contextWalkNodes(ctx, slot.nodes || [], request, childPath);
							});
						} else {
							childResult = contextWalkNodes(ctx, slot.nodes || [], request, childPath);
						}
						if (childResult && childResult.found) {
							return childResult;
						}
					}
					return { found: false };
				}
				var slotResult = block && block.__graphDefinition && ctx.withGraphBlock
					? ctx.withGraphBlock(node, block, walkSlots)
					: walkSlots();
				if (slotResult && slotResult.found) {
					return slotResult;
				}
				if (targetHere && position === "after") {
					return contextResultForTarget(ctx, node, request, nodeListPath);
				}
			}
			return { found: false };
		}

		function scopeRoot(path) {
			return String(path || "").split(".")[0];
		}

		function normalizeInclude(include) {
			if (include === undefined || include === null || include === "") {
				// what a step reads most comes first in a picker: the item of a loop, the variables, the inputs
				var first = ["current", "local", "input"];
				return first.concat(scopeNames.filter(function (scope) { return first.indexOf(scope) < 0; }));
			}
			if (typeof include === "string") {
				include = [include];
			}
			if (Object.prototype.toString.call(include) !== "[object Array]") {
				raise("INVALID_CONTEXT_INCLUDE", "Flow context include must be an array of scope names.");
			}
			var out = [];
			include.forEach(function (scope) {
				scope = String(scope || "").trim();
				if (scopeNames.indexOf(scope) === -1) {
					raise("INVALID_CONTEXT_SCOPE", "Unknown Flow scope in include: " + scope);
				}
				addUnique(out, scope);
			});
			return out;
		}

		function schemaType(schema, path) {
			if (!schema) {
				return "";
			}
			var current = schema;
			if (!path) {
				return current.type ? String(current.type) : typeof current === "string" ? current : "object";
			}
			current = schemaAtPath(schema, path);
			if (!current) {
				return "";
			}
			if (typeof current === "string") {
				return current;
			}
			if (current.type) {
				return String(current.type);
			}
			if (current.properties) {
				return "object";
			}
			if (Object.prototype.toString.call(current) === "[object Array]") {
				return "array";
			}
			return "";
		}

		function schemaTypeFromMap(schemas, path) {
			var best = "";
			Object.keys(schemas || {}).forEach(function (basePath) {
				if (pathExtends(path, basePath)) {
					if (basePath.length > best.length) {
						best = basePath;
					}
				}
			});
			if (!best) {
				return "";
			}
			var local = pathRemainder(path, best);
			return schemaType(schemas[best], local);
		}

		function analysisSchemaType(ctx, path) {
			return schemaTypeFromMap(ctx.schemas, path);
		}

		function declaredSchemaForRoot(definition, root) {
			if (root === "input") {
				return definition.input || definition.inputs || {};
			}
			if (root === "config") {
				return definition.config || {};
			}
			if (root === "result") {
				if (env.declaredOutputSchema) {
					return env.declaredOutputSchema(definition) || {};
				}
				var meta = definition && (definition.flow || definition._flow) || {};
				return definition.output || definition.outputs || meta.output || meta.outputs || {};
			}
			return {};
		}

		function pathType(definition, ctx, path, scopedSchemas) {
			var root = scopeRoot(path);
			if (path === root) {
				return schemaTypeFromMap(scopedSchemas, path) || analysisSchemaType(ctx, path) ||
					(root === "current" ? "unknown" : "object");
			}
			var local = String(path).substring(root.length + 1);
			return schemaTypeFromMap(scopedSchemas, path) || analysisSchemaType(ctx, path) ||
				schemaType(declaredSchemaForRoot(definition, root), local) || "unknown";
		}

		function pathConfidence(definition, ctx, path, scopedSchemas) {
			var root = scopeRoot(path);
			if (path === root) {
				return "declared";
			}
			if (schemaType(declaredSchemaForRoot(definition, root), String(path).substring(root.length + 1))) {
				return "declared";
			}
			if (schemaTypeFromMap(scopedSchemas, path)) {
				return "inferred";
			}
			if (analysisSchemaType(ctx, path)) {
				return "learned";
			}
			if (ctx.sourceForPath(path)) {
				return "inferred";
			}
			return "unknown";
		}

		function contextPathEntry(ctx, definition, path, currentSource, scopedSchemas) {
			var source = ctx.sourceForPath(path);
			if (!source && path === "current" && currentSource) {
				source = cloneSource(currentSource);
			}
			var entry = {
				path: path,
				type: pathType(definition, ctx, path, scopedSchemas),
				confidence: pathConfidence(definition, ctx, path, scopedSchemas)
			};
			if (source) {
				entry.producer = source;
			}
			return entry;
		}

		function propertyAttribute(property) {
			return env.sourceAttributeNameCodec().resolve(String(property), Object.keys(env.nodeEngineProperties()));
		}

		function targetPropertyDescriptor(blocks, node, property) {
			if (!node || !property) {
				return null;
			}
			var attribute = propertyAttribute(property);
			var block = blocks[blockName(node)];
			var descriptor = blockCatalog(block);
			if (attribute.namespace === "engine") return normalizeTree(env.nodeEngineProperties(node, descriptor && descriptor.outputs)[attribute.name]);
			property = attribute.name;
			return descriptor && descriptor.props ? normalizeTree(descriptor.props[property] || null) : null;
		}

		function contextForFlowRequest(blocks, request) {
			request = request || {};
			var definition = request.definition !== undefined && request.definition !== null
				? canonicalFlowDefinition(normalizeTree(request.definition))
				: parseSource(sourceForFlowRequest(request, blocks));
			definition = expandFlowDefinition(blocks, definition);
			var include = normalizeInclude(request.include);
			var detail = String(request.detail || "normal");
			if (detail === "summary") {
				detail = "compact";
			}
			if (["normal", "compact"].indexOf(detail) === -1) {
				raise("INVALID_CONTEXT_DETAIL", "Unknown Flow context detail: " + detail,
					null, "Use detail=normal or detail=compact. detail=summary is accepted as compact.");
			}
			var ctx = createAnalysisContext(blocks, request, definition);
			var hasTarget = !!(contextTargetValue(request) || request.path || request.nodePath);
			var found = contextWalkNodes(ctx, definition.nodes || [], request, "nodes");
			if (hasTarget && !found.found) {
				raise("FLOW_CONTEXT_TARGET_NOT_FOUND", "Flow context target not found: " +
					(contextTargetValue(request) || request.path || request.nodePath));
			}
			var scopes = {};
			var propertyDefinition = targetPropertyDescriptor(blocks, found.node, request.property);
			var mode = request.mode || propertyDefinition && propertyDefinition.mode || "read";
			var destinationPolicy = mode === "write" ? destinations.policy() : null;
			// in a slot of forEachChunk, parent (the caller scope) is a destination too
			if (destinationPolicy && found.iteration && !found.parallelParent) destinationPolicy.roots = destinationPolicy.roots.concat(destinationPolicy.slotRoots || []);
			if (destinationPolicy && found.parallelResult) destinationPolicy.roots = destinationPolicy.roots.filter(function (root) { return root !== "result"; });
			if (destinationPolicy) include = include.filter(function (scope) { return destinationPolicy.roots.indexOf(scope) >= 0; });
			var currentSource = found.currentSource || null;
			var scopedSchemas = found.scopedSchemas || {};
			include.forEach(function (scope) {
				var paths = ctx.paths.filter(function (path) {
					return scopeRoot(path) === scope && (!destinationPolicy || path !== scope && destinations.validate(path).valid);
				});
				if (!destinationPolicy && paths.length === 0 && ctx.paths.indexOf(scope) !== -1) {
					paths = [scope];
				}
				if (detail === "compact") {
					scopes[scope] = paths;
				} else {
					scopes[scope] = {
						paths: paths.map(function (path) {
							return contextPathEntry(ctx, definition, path, currentSource, scopedSchemas);
						})
					};
				}
			});
			var out = {
				ok: true,
				node: found.node ? nodePath(found.node) : "",
				path: found.path || "",
				property: request.property || "",
				mode: mode,
				include: include,
				detail: detail,
				scopes: scopes
			};
			if (destinationPolicy) out.destinationPolicy = destinationPolicy;
			if (propertyDefinition && propertyDefinition.kind === "schema") {
				out.schemaSources = Object.keys(ctx.schemas).filter(function (path) {
					return include.indexOf(scopeRoot(path)) >= 0 && env.schemaContract.compare(ctx.schemas[path], ctx.schemas[path]).status === "compatible";
				}).map(function (path) { return {path:path, schema:normalizeTree(ctx.schemas[path])}; });
			}
			if (found.node) {
				out.target = {
					id: nodePath(found.node),
					block: blockName(found.node),
					path: found.path || "",
					property: request.property || "",
					propertyDefinition: propertyDefinition
				};
			}
			return out;
		}


		return {
			createAnalysisContext: createAnalysisContext,
			schemaForSchemasPath: schemaForSchemasPath,
			analyzeFlowSource: analyzeFlowSource,
			analyzeFlowDefinition: analyzeFlowDefinition,
			resultSchemaFromAnalysis: resultSchemaFromAnalysis,
			contextForFlowRequest: contextForFlowRequest
		};
	}

	function invoke(name, argsLike) {
		var args = Array.prototype.slice.call(argsLike);
		var env = args.pop();
		return create(env)[name].apply(null, args);
	}

	return {
		createAnalysisContext: function () {
			return invoke("createAnalysisContext", arguments);
		},
		schemaForSchemasPath: function () {
			return invoke("schemaForSchemasPath", arguments);
		},
		analyzeFlowSource: function () {
			return invoke("analyzeFlowSource", arguments);
		},
		analyzeFlowDefinition: function () {
			return invoke("analyzeFlowDefinition", arguments);
		},
		resultSchemaFromAnalysis: function () {
			return invoke("resultSchemaFromAnalysis", arguments);
		},
		contextForFlowRequest: function () {
			return invoke("contextForFlowRequest", arguments);
		}
	};
}())
