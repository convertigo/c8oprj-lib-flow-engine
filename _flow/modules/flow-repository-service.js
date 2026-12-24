(function () {
	function create(env) {
		var File = env.File;
		var Arrays = env.Arrays;
		var FileUtils = env.FileUtils;
		var normalizeFlowScriptFunctionSyntax = env.normalizeFlowScriptFunctionSyntax;
		var parseFlowScript = env.parseFlowScript;
		var validateFlowScriptDefinition = env.validateFlowScriptDefinition;
		var stripFlowScriptMetadata = env.stripFlowScriptMetadata;
		var sourceFromDefinition = env.sourceFromDefinition;
		var projectFlowStorage = env.projectFlowStorage;
		var readProjectFlowWorkingCopy = env.readProjectFlowWorkingCopy;
		var parseSource = env.parseSource;
		var raise = env.raise;
		var sha256Hex = env.sha256Hex;
		var flowNameFromFile = env.flowNameFromFile;
		var isSampleFlowName = env.isSampleFlowName;
		var loadBlocks = env.loadBlocks;
		var listProjectFlows = env.listProjectFlows;
		var projectDir = env.projectDir;
		var currentProjectName = env.currentProjectName;
		var projectNameForRoot = env.projectNameForRoot;
		var canonicalPath = env.canonicalPath;
		var flowProjectRootFromFlowDir = env.flowProjectRootFromFlowDir;
		var engineDir = env.engineDir;
		var flowProviderName = env.flowProviderName;
		var flowCodeFileName = env.flowCodeFileName;
		var syncProjectFlowInputs = env.syncProjectFlowInputs;
		var sources = env.sources;

		function canonicalProjectName(root) {
			return root && typeof projectNameForRoot === "function"
				? String(projectNameForRoot(root) || "")
				: root ? String(new File(root).getName() || "") : "";
		}

		function inputDefinitionsFromDefinition(definition) {
			definition = definition || {};
			var meta = definition.flow || definition._flow || {};
			var inputs = meta.inputs || meta.input || definition.inputs || definition.input || {};
			return inputs && typeof inputs === "object" ? inputs : {};
		}

		function syncLoadedProjectFlowInputs(name, compiled, request) {
			if (!syncProjectFlowInputs || !compiled || !compiled.definition) {
				return null;
			}
			var inputDefinitions = inputDefinitionsFromDefinition(compiled.definition);
			if (!Object.keys(inputDefinitions).length) {
				return null;
			}
			try {
				return syncProjectFlowInputs(name, inputDefinitions, request || {});
			} catch (e) {
				return {
					synced: false,
					error: String(e && e.message || e)
				};
			}
		}

		function sourceFromFlowScript(blocks, name, code, allowMissingBlocks) {
			code = normalizeFlowScriptFunctionSyntax(code);
			var definition = parseFlowScript(blocks, code, allowMissingBlocks ? {allowMissingBlocks: true} : undefined);
			var diagnostics = validateFlowScriptDefinition(blocks, definition);
			var errors = diagnostics.filter(function (diagnostic) {
				return diagnostic.severity === "error" && !(allowMissingBlocks &&
					(diagnostic.code === "UNKNOWN_BLOCK" || diagnostic.code === "BLOCK_DEPENDENCY_MISSING"));
			});
			if (errors.length) {
				var error = new Error("The FlowScript" + (name && name !== "Flow" ? " of " + name : "") + " is not valid" + (errors[0].message ? ": " + errors[0].message : "."));
				error.code = "FLOWSCRIPT_CANONICAL_INVALID";
				error.details = diagnostics;
				error.hint = "Fix the .flow.js file or regenerate it from a valid Flow model.";
				throw error;
			}
			var clean = stripFlowScriptMetadata(definition);
			return {
				source: sourceFromDefinition(clean),
				definition: clean,
				diagnostics: diagnostics
			};
		}

		// The text of the FlowScript file of a Flow: null without a file.
		function readProjectFlowFileCode(name, request) {
			var storage = projectFlowStorage(name);
			var official = officialMode(request);
			if (!official && sources ? sources.isFile(storage.codeFile) : storage.codeFile.isFile()) {
				var code = !official && sources ? sources.read(storage.codeFile)
					: FileUtils.readFileToString(storage.codeFile, "UTF-8");
				return code === null || code === undefined ? null : String(code);
			}
			return null;
		}

		// The FlowScript of a Flow as getProjectFlow reads it (the working copy of a loaded Flow, else its file), without
		// compiling it: {code, codeFile}, or null without a source. A Flow that no longer compiles (a block it calls
		// changed its contract) stays readable for its repair.
		function readProjectFlowCode(name, request) {
			var storage = projectFlowStorage(name);
			var official = officialMode(request);
			var codeFile = String(storage.codeFile.getAbsolutePath());
			if (!official && sources && sources.removed(storage.codeFile)) {
				return null;
			}
			var working = official || !env.readProjectFlowWorkingCode || sources && sources.draft(storage.codeFile) !== null
				? null
				: env.readProjectFlowWorkingCode(name, false);
			if (working) {
				return { code: String(working.code), codeFile: String(working.codeFile || codeFile) };
			}
			var code = readProjectFlowFileCode(name, request);
			return code === null ? null : { code: code, codeFile: codeFile };
		}

		function officialMode(request) {
			request = request || {};
			return request.official === true
				|| request.draft === false
				|| String(request.official || "").toLowerCase() === "true"
				|| String(request.mode || "").toLowerCase() === "official"
				|| String(request.stage || "").toLowerCase() === "official";
		}

		function getProjectFlow(name, blocks, request) {
			var storage = projectFlowStorage(name);
			var official = officialMode(request);
			if (!official && sources && sources.removed(storage.codeFile)) {
				raise("UNKNOWN_FLOW", "Unknown Flow: " + name);
			}
			var working = official || !readProjectFlowWorkingCopy || sources && sources.draft(storage.codeFile) !== null
				? null
				: readProjectFlowWorkingCopy(name, blocks || loadBlocks(), false);
			if (working) {
				return working;
			}
			var code = readProjectFlowFileCode(name, request);
			if (code !== null) {
				var compiled = sourceFromFlowScript(blocks || loadBlocks(), name, code);
				var inputSync = syncLoadedProjectFlowInputs(name, compiled, request);
				return {
					name: String(name),
					format: "flowscript",
					file: String(storage.codeFile.getAbsolutePath()),
					sourceFile: "",
					codeFile: String(storage.codeFile.getAbsolutePath()),
					code: code,
					revision: sha256Hex(code),
					source: compiled.source,
					definition: compiled.definition,
					diagnostics: compiled.diagnostics,
					inputSync: inputSync
				};
			}
			raise("UNKNOWN_FLOW", "Unknown Flow: " + name,
				null, "Flows are canonical FlowScript files: " + env.sourcePaths.flows + "/" + flowCodeFileName(name) + ".");
		}

		function listFlowsFromRoot(root, projectName, origin, samplesOnly) {
			root = root ? new File(root) : null;
			var dir = root ? new File(root, env.sourcePaths.flows) : null;
			if (!dir || !(sources ? sources.isDirectory(dir) : dir.isDirectory())) {
				return [];
			}
			var listed = sources ? sources.files(dir) : dir.listFiles();
			if (!listed) {
				return [];
			}
			var files = sources ? listed : Arrays.asList(listed).toArray();
			files.sort(function (a, b) {
				return String(a.getName()).localeCompare(String(b.getName()));
			});
			var byName = {};
			files.filter(function (file) {
				return (sources ? sources.isFile(file) : file.isFile()) && String(file.getName()).endsWith(".flow.js");
			}).forEach(function (file) {
				var name = flowNameFromFile(file);
				if (!name || (samplesOnly === true && !isSampleFlowName(name))) {
					return;
				}
				byName[name] = {
					name: name,
					file: file,
					format: "flowscript"
				};
			});
			return Object.keys(byName).sort().map(function (name) {
				var entry = byName[name];
				var file = entry.file;
				var raw = sources ? sources.read(file) : String(FileUtils.readFileToString(file, "UTF-8"));
				var source = sourceFromFlowScript(loadBlocks(), name, raw).source;
				return {
					name: name,
					project: projectName || canonicalProjectName(root),
					origin: origin || "project",
					format: entry.format,
					file: String(file.getAbsolutePath()),
					source: source,
					code: entry.format === "flowscript" ? raw : "",
					size: Number(file.length()),
					lastModified: Number(file.lastModified())
				};
			});
		}

		function visibleSearchFlows(request) {
			var flows = [];
			var currentRoot = projectDir();
			var currentProject = currentProjectName(request) || canonicalProjectName(currentRoot);
			var blocks = loadBlocks();
			listProjectFlows().flows.forEach(function (flow) {
				var current = getProjectFlow(flow.name, blocks);
				flows.push(Object.assign({}, flow, {
					project: currentProject,
					origin: "project",
					source: current.source,
					code: current.code || ""
				}));
			});
			if (request.includeLibrarySamples === false) {
				return flows;
			}
			var seen = {};
			flows.forEach(function (flow) {
				seen[canonicalPath(new File(flow.file))] = true;
			});
			var engineRoot = flowProjectRootFromFlowDir(engineDir());
			var engineProvider = flowProviderName(engineDir(), "lib_flow_engine");
			listFlowsFromRoot(engineRoot, engineProvider, "core", true).forEach(function (flow) {
				var key = canonicalPath(new File(flow.file));
				if (!seen[key]) {
					seen[key] = true;
					flows.push(flow);
				}
			});
			return flows;
		}

		return {
			sourceFromFlowScript: sourceFromFlowScript,
			getProjectFlow: getProjectFlow,
			readProjectFlowCode: readProjectFlowCode,
			listFlowsFromRoot: listFlowsFromRoot,
			visibleSearchFlows: visibleSearchFlows
		};
	}

	return {
		sourceFromFlowScript: function (blocks, name, code, env, allowMissingBlocks) {
			return create(env).sourceFromFlowScript(blocks, name, code, allowMissingBlocks);
		},
		getProjectFlow: function (name, blocks, request, env) {
			if (!env) {
				env = request;
				request = null;
			}
			return create(env).getProjectFlow(name, blocks, request);
		},
		readProjectFlowCode: function (name, request, env) {
			return create(env).readProjectFlowCode(name, request);
		},
		listFlowsFromRoot: function (root, projectName, origin, samplesOnly, env) {
			return create(env).listFlowsFromRoot(root, projectName, origin, samplesOnly);
		},
		visibleSearchFlows: function (request, env) {
			return create(env).visibleSearchFlows(request);
		}
	};
}())
