(function () {
	function schemaFlowDir(dir, flowName, env) {
		var root = dir.getCanonicalFile();
		var flowDir = new env.File(root, flowName).getCanonicalFile();
		if (!flowName || flowName === "." || flowName === ".." ||
			String(flowDir.getAbsolutePath()) === String(root.getAbsolutePath()) ||
			!flowDir.toPath().startsWith(root.toPath())) {
			env.raise("FLOW_SCHEMA_PATH_INVALID", "Flow schema storage requires a strict child directory.");
		}
		return flowDir;
	}

	function schemaNodeKey(node, outPath, env) {
		return env.safeFilePart(env.nodePath(node) || outPath || env.blockName(node));
	}

	function outputSchemaFile(request, definition, node, property, outPath, env) {
		var dir = env.projectSchemasDir();
		var flowName = env.flowNameFor(request, definition);
		var nodeKey = schemaNodeKey(node, outPath, env);
		if (!dir || !flowName || !nodeKey) {
			return null;
		}
		var flowDir = schemaFlowDir(dir, flowName, env);
		return new env.File(flowDir, nodeKey + "." + env.safeFilePart(property || "out") + ".schema.json");
	}

	function resultSchemaFile(request, definition, env) {
		var dir = env.projectSchemasDir();
		var flowName = env.flowNameFor(request, definition);
		if (!dir || !flowName) {
			return null;
		}
		return new env.File(schemaFlowDir(dir, flowName, env), "result.out.schema.json");
	}

	function readOutputSchema(request, definition, node, property, outPath, env) {
		var file = outputSchemaFile(request, definition, node, property, outPath, env);
		if (!file || !file.isFile()) {
			return null;
		}
		return JSON.parse(String(env.FileUtils.readFileToString(file, "UTF-8")));
	}

	function requireOutputSchemaFile(request, definition, node, property, outPath, env, action) {
		var file = outputSchemaFile(request, definition, node, property, outPath, env);
		if (!file) {
			env.raise("FLOW_SCHEMA_UNAVAILABLE", "Flow node output schema storage is unavailable.",
				null, "Run through a named Flow/project context and make sure the node output path is known before calling " + action + ".");
		}
		return file;
	}

	function writeOutputSchema(request, definition, node, property, outPath, schema, env) {
		var file = requireOutputSchemaFile(request, definition, node, property, outPath, env, "adopt");
		schema = env.normalizeTree(schema || {});
		file.getParentFile().mkdirs();
		env.FileUtils.writeStringToFile(file, JSON.stringify(schema, null, 2), "UTF-8");
		clearConvertigoSchemaCache(request, env);
		return {
			ok: true,
			written: true,
			file: String(file.getAbsolutePath()),
			schema: schema
		};
	}

	function deleteOutputSchema(request, definition, node, property, outPath, env) {
		var file = requireOutputSchemaFile(request, definition, node, property, outPath, env, "remove");
		var deleted = file.isFile() ? file["delete"]() : false;
		clearConvertigoSchemaCache(request, env);
		return {
			ok: true,
			deleted: deleted,
			file: String(file.getAbsolutePath())
		};
	}

	// The stored schema of a result, or null when there is none to read. A file that is empty or is not JSON (cut by a
	// crash, left with the marks of a merge conflict) counts as no file: the schema is read from the code again, and
	// the next learning run writes the file again.
	function readResultSchema(request, definition, env) {
		var file = resultSchemaFile(request, definition, env);
		return file && file.isFile() ? storedSchema(file, env) : null;
	}

	function storedSchema(file, env) {
		try {
			var schema = JSON.parse(String(env.FileUtils.readFileToString(file, "UTF-8")));
			return schema && typeof schema === "object" && Object.prototype.toString.call(schema) !== "[object Array]" ? schema : null;
		} catch (unreadable) {
			return null;
		}
	}

	// Written beside the file then moved onto it in one step: a reader, or a crash, never meets half a file.
	function writeStoredSchema(file, schema, env) {
		var dir = file.getParentFile();
		dir.mkdirs();
		var draft = env.File.createTempFile("result.out.schema.", ".tmp", dir);
		try {
			env.FileUtils.writeStringToFile(draft, JSON.stringify(schema, null, 2) + "\n", "UTF-8");
			var options = Packages.java.nio.file.StandardCopyOption;
			Packages.java.nio.file.Files.move(draft.toPath(), file.toPath(), options.REPLACE_EXISTING, options.ATOMIC_MOVE);
		} finally {
			if (draft.exists()) {
				draft["delete"]();
			}
		}
	}

	function learnOutputSchema(request, definition, node, property, outPath, value, env) {
		var file = outputSchemaFile(request, definition, node, property, outPath, env);
		if (!file || file.isFile()) {
			return { learned: false, file: file ? String(file.getAbsolutePath()) : "" };
		}
		var schema = env.inferSchema(value);
		file.getParentFile().mkdirs();
		env.FileUtils.writeStringToFile(file, JSON.stringify(schema, null, 2), "UTF-8");
		if (env.invalidateGeneratedSchemaDependencies) env.invalidateGeneratedSchemaDependencies();
		return {
			learned: true,
			file: String(file.getAbsolutePath()),
			schema: schema
		};
	}

	function clearConvertigoSchemaCache(request, env) {
		if (env.invalidateGeneratedSchemaDependencies) env.invalidateGeneratedSchemaDependencies();
		try {
			var projectName = env.currentProjectName(request);
			if (projectName) {
				Packages.com.twinsoft.convertigo.engine.Engine.theApp.schemaManager.clearCache(projectName);
			}
		} catch (e) {
		}
	}

	function declaredOutputSchema(definition) {
		var meta = definition && (definition.flow || definition._flow) || {};
		var schema = definition && (definition.output || definition.outputs) || meta.output || meta.outputs;
		return schema && Object.keys(schema).length > 0 ? schema : null;
	}

	function declaredPropertyOutputSchema(catalog, property, env) {
		if (!catalog || !property) {
			return null;
		}
		var outputs = catalog.outputs || catalog.output || {};
		if (!outputs || typeof outputs !== "object") {
			return null;
		}
		var schema = outputs[property] || (property === "out" ? outputs : null);
		return schema && typeof schema === "object" ? env.normalizeTree(schema) : null;
	}

	function summary(schema, env) {
		return env.summarizeSchema(schema);
	}

	// Asked by the run of a developer only (learnResultSchema). The result is sampled, never walked whole, and what is
	// stored is completed, never reduced: a field seen since is added, a type left unknown (an empty list) takes the
	// one seen, and what was known stays whatever the next results are (no rows, null, an error instead of the data).
	// A stored file a human keeps read-only, or wrote in the short form, is left as it is.
	function learnResultSchema(request, definition, value, env) {
		if (declaredOutputSchema(definition)) {
			return { learned: false, declared: true };
		}
		var file = resultSchemaFile(request, definition, env);
		if (!file) {
			return { learned: false, file: "" };
		}
		var path = String(file.getAbsolutePath());
		var known = file.isFile() ? storedSchema(file, env) : null;
		if (file.isFile() && !file.canWrite() || known && typeof known.type !== "string") {
			return { learned: false, file: path };
		}
		var schema = env.inferSampleSchema(value);
		if (known) {
			schema = env.completeSchema(known, schema);
			if (JSON.stringify(schema) === JSON.stringify(known)) {
				return { learned: false, file: path };
			}
		}
		writeStoredSchema(file, schema, env);
		clearConvertigoSchemaCache(request, env);
		return {
			learned: true,
			file: path,
			schema: schema
		};
	}

	function reset(request, env) {
		request = request || {};
		var blocks = env.loadBlocks();
		var flowName = env.flowNameFor(request, {});
		var hasInlineSource = request.definition !== undefined && request.definition !== null ||
			request.flowSource !== undefined && request.flowSource !== null && String(request.flowSource).trim() !== "";
		var definition = {};
		try {
			definition = env.parseSource(env.sourceForFlowRequest(request, blocks));
			if (!flowName) {
				flowName = env.flowNameFor(request, definition);
			}
		} catch (e) {
			if (hasInlineSource || !flowName) {
				throw e;
			}
			definition = {
				name: flowName
			};
		}
		var dir = env.projectSchemasDir();
		if (!dir) {
			env.raise("FLOW_SCHEMA_UNAVAILABLE", "Flow schema storage is unavailable.",
				null, "Run through a Flow requestable or set __flowProjectDir in standalone tests.");
		}
		if (!flowName) {
			env.raise("FLOW_SCHEMA_FLOW_REQUIRED", "Flow schema reset requires a flow name.");
		}
		var nodeId = request.node || request.nodeId || request.id || "";
		if (nodeId) {
			var file = outputSchemaFile({
				flowName: flowName
			}, definition, {
				id: nodeId,
				block: request.block || ""
			}, request.property || "out", request.out || request.path || "", env);
			var deleted = file && file.isFile() ? file["delete"]() : false;
			if (deleted) clearConvertigoSchemaCache(request, env);
			return {
				ok: true,
				deleted: deleted,
				file: file ? String(file.getAbsolutePath()) : ""
			};
		}
		var flowDir = schemaFlowDir(dir, flowName, env);
		var existed = flowDir.isDirectory();
		if (existed) {
			env.FileUtils.deleteDirectory(flowDir);
			clearConvertigoSchemaCache(request, env);
		}
		return {
			ok: true,
			deleted: existed,
			dir: String(flowDir.getAbsolutePath())
		};
	}

	return {
		schemaNodeKey: schemaNodeKey,
		outputSchemaFile: outputSchemaFile,
		resultSchemaFile: resultSchemaFile,
		readOutputSchema: readOutputSchema,
		readResultSchema: readResultSchema,
		learnOutputSchema: learnOutputSchema,
		writeOutputSchema: writeOutputSchema,
		deleteOutputSchema: deleteOutputSchema,
		clearConvertigoSchemaCache: clearConvertigoSchemaCache,
		declaredOutputSchema: declaredOutputSchema,
		declaredPropertyOutputSchema: declaredPropertyOutputSchema,
		summary: summary,
		learnResultSchema: learnResultSchema,
		reset: reset
	};
}())
