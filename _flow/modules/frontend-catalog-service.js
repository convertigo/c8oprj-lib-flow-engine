(function () {
	function frontbuilderSettings(config) {
		var root = config && config.frontbuilder;
		if (!root || typeof root !== "object") {
			return [];
		}
		return Object.keys(root).sort().map(function (key) {
			var settings = root[key];
			if (!settings || typeof settings !== "object") {
				settings = {};
			}
			return {
				name: key,
				settings: settings
			};
		});
	}

	function resolveFile(base, value, env) {
		var path = String(value || "").trim();
		if (!path) {
			return null;
		}
		var file = new env.File(path);
		if (!file.isAbsolute()) {
			file = new env.File(base, path);
		}
		return file;
	}

	function resourceRootForSettings(settings, env) {
		var projectRoot = env.projectDir();
		if (!projectRoot) {
			return null;
		}
		return resolveFile(projectRoot, settings.resourceRoot || "", env);
	}

	function modelFileForSettings(settings, env) {
		var projectRoot = env.projectDir();
		if (!projectRoot || !settings || !settings.modelPath) {
			return null;
		}
		return resolveFile(projectRoot, settings.modelPath || "", env);
	}

	function modelComponentsDirForSettings(settings, env) {
		var modelFile = modelFileForSettings(settings, env);
		if (!modelFile) {
			return null;
		}
		var parent = modelFile.getParentFile();
		return parent ? new env.File(parent, "components") : null;
	}

	// The component folders of the model of a builder: beside its entry, and src/lib/components
	// where the palette creates a project UI block (frontendComponentSourceDirectory).
	function modelComponentsDirsForSettings(builderName, settings, env) {
		var beside = modelComponentsDirForSettings(settings, env);
		if (!beside) {
			return [];
		}
		return [beside, new env.File(projectFrontendRootForSettings(builderName, settings, env),
			frontendComponentSourceDirectory(builderName, settings, env))];
	}

	function projectFrontendRootForSettings(builderName, settings, env) {
		var projectRoot = env.projectDir();
		if (!projectRoot) {
			return null;
		}
		return new env.File(projectRoot, env.sourcePaths.path("frontbuilder/" + safePathSegment(builderName || "svelte")));
	}

	function canonicalPath(file) {
		if (!file) {
			return "";
		}
		try {
			return String(file.getCanonicalPath());
		} catch (e) {
			return String(file.getAbsolutePath());
		}
	}

	function sameFile(left, right) {
		var leftPath = canonicalPath(left);
		var rightPath = canonicalPath(right);
		return leftPath && rightPath && leftPath === rightPath;
	}

	function arrayCopy(value, fallback) {
		if (Object.prototype.toString.call(value) === "[object Array]") {
			return value.slice();
		}
		if (typeof value === "string" && value) {
			return [value];
		}
		return fallback ? fallback.slice() : [];
	}

	function frontendUiBlockTraits(raw) {
		if (raw && raw.traits && typeof raw.traits === "object" && !Array.isArray(raw.traits)) {
			return Object.keys(raw.traits);
		}
		return arrayCopy(raw && raw.traits, ["ui.block"]);
	}

	function frontendActionTraits(raw) {
		return arrayCopy(raw && raw.traits, ["ui.action"]);
	}

	function frontendDefinitionTraits(value, fallback) {
		return arrayCopy(value, fallback);
	}

	function withCommonUiProperties(descriptor) {
		var traits = descriptor && arrayCopy(descriptor.traits, []);
		if (!descriptor || descriptor.kind !== "widget" ||
				traits.indexOf("ui.block") < 0 ||
				descriptor.insert && descriptor.insert.kind === "pageContent") {
			return descriptor;
		}
		var properties = Object.assign({}, descriptor.properties || {});
		if (properties.id && typeof properties.id === "object") {
			properties.id = Object.assign({}, properties.id, {
				hidden: true
			});
		}
		descriptor.properties = Object.assign({
			"class": {
				label: "Classes",
				category: "Base properties",
				kind: "binding",
				type: "string",
				"default": "",
				description: "Application CSS class names from a literal, expression or schema-backed source.",
				// Offered on every UI block, never declared by its source.
				common: true
			},
			style: {
				label: "Style",
				category: "Base properties",
				kind: "binding",
				type: "string",
				"default": "",
				description: "Inline CSS declarations from a literal, expression or schema-backed source, typically custom properties driven by state: \"--angle:\" + page.second * 6 + \"deg\".",
				common: true
			}
		}, properties);
		return descriptor;
	}

	function currentProjectProvider(env) {
		var projectRoot = env.projectDir && env.projectDir();
		return projectRoot && typeof env.projectNameForRoot === "function"
			? String(env.projectNameForRoot(projectRoot) || "project")
			: projectRoot ? String(projectRoot.getName()) : "project";
	}

	function projectRootForResourceRoot(root, env) {
		var path = canonicalPath(root);
		if (!path) {
			return null;
		}
		// Match the frontend root, not any ancestor also named _flow.
		var marker = env.File.separator + env.sourcePaths.path("frontbuilder").split("/").join(String(env.File.separator)) + env.File.separator;
		var index = path.lastIndexOf(marker);
		if (index < 0) {
			return null;
		}
		var projectPath = path.substring(0, index);
		if (!projectPath) {
			return null;
		}
		return new env.File(projectPath);
	}

	function projectProviderForResourceRoot(root, env) {
		var projectRoot = projectRootForResourceRoot(root, env);
		if (!projectRoot) {
			return "";
		}
		return typeof env.projectNameForRoot === "function"
			? String(env.projectNameForRoot(projectRoot) || "")
			: String(projectRoot.getName());
	}

	function rootProvider(root, projectFrontendRoot, builderName, settings, env) {
		if (sameFile(root, projectFrontendRoot)) {
			return currentProjectProvider(env);
		}
		return projectProviderForResourceRoot(root, env) || "frontbuilder." + builderName;
	}

	function isUnderProject(file, env) {
		var projectRoot = env.projectDir && env.projectDir();
		var projectPath = canonicalPath(projectRoot);
		var filePath = canonicalPath(file);
		return !!projectPath && !!filePath && (filePath === projectPath || filePath.indexOf(projectPath + env.File.separator) === 0);
	}

	function sourceMetadataForFile(file, builderName, env, providerHint) {
		var provider = projectProviderForResourceRoot(file, env) || providerHint || "frontbuilder." + builderName;
		var writable = isUnderProject(file, env);
		var providerProjectRoot = projectRootForResourceRoot(file, env);
		var metadata = {
			provider: provider,
			sourcePath: String(file.getAbsolutePath()),
			file: String(file.getAbsolutePath()),
			sourceOrigin: writable ? "project" : "library",
			sourceWritable: writable
		};
		if (typeof env.resourceRelativePath === "function") {
			var relativeRoot = providerProjectRoot || (writable ? env.projectDir() : null);
			if (relativeRoot) {
				// Roots are canonical (projectRootForResourceRoot); relativize the canonical file too.
				metadata.sourceRelativePath = env.resourceRelativePath(
					new env.File(canonicalPath(relativeRoot)), new env.File(canonicalPath(file)));
			}
		}
		return metadata;
	}

	function sortedFiles(dir, env) {
		if (env.sources) return dir ? env.sources.files(dir) : [];
		var files = dir && dir.listFiles();
		if (!files) {
			return [];
		}
		files = env.Arrays.asList(files).toArray();
		files.sort(function (a, b) {
			return String(a.getName()).localeCompare(String(b.getName()));
		});
		return files;
	}
	function isFile(file, env) { return env.sources ? env.sources.isFile(file) : file.isFile(); }
	function isDirectory(file, env) { return env.sources ? env.sources.isDirectory(file) : file.isDirectory(); }

	function sourceForFile(file, env) {
		if (env.sources) return env.sources.read(file);
		return typeof env.sourceForFile === "function"
			? String(env.sourceForFile(file))
			: String(env.FileUtils.readFileToString(file, "UTF-8"));
	}

	function addDraftFiles(dir, env, out, accept) {
		if (env.sources) return; // Discovery already uses the complete working-copy view.
		if (!dir || typeof env.draftFilesUnder !== "function") {
			return;
		}
		var seen = {};
		out.forEach(function (file) {
			seen[canonicalPath(file)] = true;
		});
		env.draftFilesUnder(dir).forEach(function (file) {
			var path = canonicalPath(file);
			if (!path || seen[path] || !accept(String(file.getName()))) {
				return;
			}
			seen[path] = true;
			out.push(file);
		});
		out.sort(function (left, right) {
			return canonicalPath(left).localeCompare(canonicalPath(right));
		});
	}

	function collectUiBlockFiles(dir, env, out) {
		sortedFiles(dir, env).forEach(function (file) {
			if (isDirectory(file, env)) {
				collectUiBlockFiles(file, env, out);
				return;
			}
			if (isFile(file, env) && String(file.getName()).endsWith(".uiblock.json")) {
				out.push(file);
			}
		});
		addDraftFiles(dir, env, out, function (name) {
			return name.endsWith(".uiblock.json");
		});
	}

	function collectSvelteComponentFiles(dir, env, out) {
		sortedFiles(dir, env).forEach(function (file) {
			if (isDirectory(file, env)) {
				collectSvelteComponentFiles(file, env, out);
				return;
			}
			if (!isFile(file, env)) {
				return;
			}
			var name = String(file.getName());
			if ((name.endsWith(".flow.svelte") || name.endsWith(".svelte")) &&
					!name.endsWith(".svelte.js") && !name.endsWith(".svelte.ts")) {
				out.push(file);
			}
		});
		addDraftFiles(dir, env, out, function (name) {
			return (name.endsWith(".flow.svelte") || name.endsWith(".svelte")) &&
				!name.endsWith(".svelte.js") && !name.endsWith(".svelte.ts");
		});
	}

	function collectSvelteActionFiles(dir, env, out) {
		sortedFiles(dir, env).forEach(function (file) {
			if (isDirectory(file, env)) {
				collectSvelteActionFiles(file, env, out);
				return;
			}
			if (!isFile(file, env)) {
				return;
			}
			var name = String(file.getName());
			if (name.endsWith(".svelte.js") || name.endsWith(".svelte.ts")) {
				out.push(file);
			}
		});
		addDraftFiles(dir, env, out, function (name) {
			return name.endsWith(".svelte.js") || name.endsWith(".svelte.ts");
		});
	}

	function svelteConst(source, name) {
		source = String(source || "");
		var marker = "export const " + name;
		var index = source.indexOf(marker);
		if (index < 0) {
			return null;
		}
		var equals = source.indexOf("=", index + marker.length);
		if (equals < 0) {
			return null;
		}
		var start = source.indexOf("{", equals);
		if (start < 0) {
			return null;
		}
		var depth = 0;
		var quote = "";
		var escaped = false;
		for (var i = start; i < source.length; i++) {
			var ch = source.charAt(i);
			if (quote) {
				if (escaped) {
					escaped = false;
				} else if (ch === "\\") {
					escaped = true;
				} else if (ch === quote) {
					quote = "";
				}
				continue;
			}
			if (ch === "\"" || ch === "'" || ch === "`") {
				quote = ch;
				continue;
			}
			if (ch === "{") {
				depth++;
			} else if (ch === "}") {
				depth--;
				if (depth === 0) {
					try {
						return Function("return (" + source.substring(start, i + 1) + ");")();
					} catch (e) {
						return null;
					}
				}
			}
			}
			return null;
		}

	function svelteMeta(source) {
		return svelteConst(source, "_meta");
	}

	function svelteFlow(source) {
		return svelteConst(source, "_flow");
	}

	function svelteComponentMeta(source, file) {
		var meta = svelteMeta(source);
		if (meta) {
			return meta;
		}
		return flowComponentMeta(svelteFlow(source), file) || frontAstComponentMeta(source, file);
	}

	function frontAstComponentMeta(source, file) {
		source = String(source || "");
		var match = source.match(/<FlowComponent\b([^>]*)>/);
		if (!match) {
			return null;
		}
		var attrs = parseTagAttributes(match[1]);
		var componentName = String(file.getName()).replace(/\.flow\.svelte$/, "").replace(/\.svelte$/, "");
		var id = String(attrs.id || componentName.charAt(0).toLowerCase() + componentName.substring(1)).trim();
		if (id.indexOf(".") < 0) {
			id = "project." + id;
		}
		var nameParts = frontendNameParts(id, componentName);
		var label = String(attrs.label || attrs.title || componentName);
		return {
			version: 1,
			id: id,
			name: label,
			label: label,
			category: "Project / UI blocks",
			kind: "widget",
			tag: componentName,
			icon: attrs.icon || "mdi:view-module-outline",
			runtime: "flow-svelte",
			description: attrs.description || label,
			traits: ["ui.block"],
			targetKinds: ["frontendStructure", "frontendSlot", "frontendPage", "frontendRouteLayout", "frontendComponent"],
			acceptedPositions: ["inside"],
			props: {},
			snippets: {},
			insert: {
				id: nameParts.localName,
				kind: nameParts.localName,
				tag: componentName
			},
			implementation: {
				kind: "flow-svelte",
				file: "./" + String(file.getName())
			}
		};
	}

	function parseTagAttributes(raw) {
		var props = {};
		var re = /([A-Za-z_][A-Za-z0-9_:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*)\}|([^\s>]+))/g;
		var match;
		while ((match = re.exec(String(raw || ""))) !== null) {
			props[match[1]] = match[2] !== undefined ? match[2]
				: match[3] !== undefined ? match[3]
				: match[4] !== undefined ? match[4]
				: match[5] !== undefined ? match[5]
				: "";
		}
		return props;
	}

	// Inputs of a Flow-defined component: bindable values, as the builder edits them.
	function flowComponentInputs(props) {
		var inputs = {};
		Object.keys(props || {}).forEach(function (name) {
			var entry = props[name] && typeof props[name] === "object" ? props[name] : {};
			inputs[name] = Object.assign({ category: "Inputs", kind: "binding", type: "string" }, entry);
		});
		return inputs;
	}

	function flowComponentMeta(flow, file) {
		if (!flow || typeof flow !== "object") {
			return null;
		}
		flow = flow || {};
		var kind = String(flow.kind || "").trim();
		if (kind && kind !== "component") {
			return null;
		}
		var componentName = String(file.getName()).replace(/\.flow\.svelte$/, "").replace(/\.svelte$/, "");
		var id = String(flow.id || componentName.charAt(0).toLowerCase() + componentName.substring(1)).trim();
		if (id.indexOf(".") < 0) {
			id = "project." + id;
		}
		var nameParts = frontendNameParts(id, componentName);
		return {
			version: flow.version || 1,
			id: id,
			name: flow.name || flow.title || componentName,
			label: flow.label || flow.title || componentName,
			category: flow.category || "Project / UI blocks",
			kind: flow.blockKind || "widget",
			tag: flow.tag || componentName,
			icon: flow.icon || "mdi:view-module-outline",
			runtime: "flow-svelte",
			description: flow.description || flow.title || "",
			traits: frontendUiBlockTraits(flow),
			slots: flow.slots || {},
			targetKinds: flow.targetKinds || ["frontendStructure", "frontendSlot", "frontendPage", "frontendRouteLayout", "frontendComponent"],
			acceptedPositions: flow.acceptedPositions || ["inside"],
			props: flowComponentInputs(flow.props || flow.properties || {}),
			snippets: flow.snippets || {},
			insert: flow.insert || {
				id: nameParts.localName,
				kind: nameParts.localName,
				tag: flow.tag || componentName
			},
			implementation: flow.implementation || {
				kind: "flow-svelte",
				file: "./" + String(file.getName())
			}
		};
	}

	// The handlers the component receives among its props (onclick, onchange): the events it raises itself.
	function raisedHandlers(source) {
		var props = /\blet\s*\{([\s\S]*?)\}\s*(?::[^=;]+)?=\s*\$props\(\)/.exec(String(source || "").replace(/<script\s+module>[\s\S]*?<\/script>/, ""));
		return (props ? props[1].match(/(?:^|[\s,{])on[a-z]+(?=\s*[=,}]|\s*$)/g) || [] : []).map(function (name) { return name.replace(/^[^o]*/, ""); });
	}

	function normalizeSvelteComponent(raw, file, builderName, settings, env, providerHint, traitDirs, handlers) {
		if (!raw) {
			return null;
		}
		raw = env.normalizeTree(raw || {});
		var fileName = String(file.getName());
		var componentName = fileName.replace(/\.flow\.svelte$/, "").replace(/\.svelte$/, "");
		var insert = raw.insert || {};
		var id = String(raw.id || "").trim();
		if (!id) {
			id = "svelte." + componentName.charAt(0).toLowerCase() + componentName.substring(1);
		}
		var source = sourceMetadataForFile(file, builderName, env, providerHint);
		if (source.sourceOrigin === "library" && id.indexOf("project.") === 0 && source.provider) {
			id = source.provider + "." + id.substring("project.".length);
		}
		var nameParts = frontendNameParts(id, componentName);
		var label = raw.label || raw.name || componentName;
		if (!insert.id) {
			insert.id = insert.kind || nameParts.localName;
		}
		if (!insert.kind) {
			// as its tag is read again: entity.table is an EntityTable, not a table
			insert.kind = raw.tag ? String(raw.tag).charAt(0).toLowerCase() + String(raw.tag).substring(1) : nameParts.localName;
		}
		if (!insert.tag) {
			insert.tag = componentName;
		}
		var properties = raw.properties || raw.props || {};
		var uiTraits = raw.traits && typeof raw.traits === "object" && Object.prototype.toString.call(raw.traits) !== "[object Array]"
			? Object.keys(raw.traits) : frontendUiBlockTraits(raw);
		// Traits bring shared properties (disabled of ui.control...), composed by the shared module.
		var composed = typeof env.composeTraits === "function" ? env.composeTraits({ properties: properties, traits: raw.traits || uiTraits }, traitDirs) : null;
		if (composed) {
			properties = composed.properties;
			uiTraits = composed.traits;
		}
		var descriptor = {
			id: id,
			name: raw.name || label,
			localName: raw.localName || nameParts.localName,
			namespace: raw.namespace || nameParts.namespace,
			label: label,
			category: raw.category || "Svelte / UI blocks",
			kind: raw.kind || "widget",
			tag: raw.tag || insert.tag || componentName,
			aliases: raw.aliases && Object.prototype.toString.call(raw.aliases) === "[object Array]" ? raw.aliases.slice() : [],
			targetKinds: raw.targetKinds || ["frontendStructure", "frontendSlot", "frontendPage", "frontendRouteLayout", "frontendComponent"],
			acceptedPositions: raw.acceptedPositions || ["inside"],
			description: raw.description || "",
			longDescription: raw.longDescription || "",
			icon: raw.icon || "mdi:view-module-outline",
			traits: uiTraits,
			slots: raw.slots || {},
			handlers: handlers || [],
			// the events the component raises (_meta.events: click, selectionChange...), handled by On<Event>
			events: raw.events && typeof raw.events === "object" && !Array.isArray(raw.events) ? raw.events : {},
			insert: insert,
			defaults: raw.defaults || insert,
			properties: properties,
			snippets: raw.snippets || {},
			runtime: raw.runtime || (fileName.endsWith(".flow.svelte") ? "flow-svelte" : "svelte"),
			implementation: raw.implementation || {
				kind: fileName.endsWith(".flow.svelte") ? "flow-svelte" : "svelte",
				file: String(file.getAbsolutePath())
			},
			builder: builderName,
			target: settings.target || "",
			provider: source.provider,
			declaredProvider: raw.provider || "",
			visibility: raw.visibility || "public",
			sourceBacked: true,
			descriptorKind: "source",
			sourcePath: source.sourcePath,
			sourceRelativePath: source.sourceRelativePath || "",
			sourceOrigin: source.sourceOrigin,
			file: source.file,
			sourceWritable: source.sourceWritable
		};
		if (typeof env.resolveBlockIcon === "function") {
			env.resolveBlockIcon({
				__flowFile: String(file.getAbsolutePath())
			}, descriptor);
		}
		return descriptor;
	}

	function normalizeSvelteAction(raw, file, builderName, settings, env, providerHint) {
		raw = env.normalizeTree(raw || {});
		var fileName = String(file.getName());
		var actionName = fileName.replace(/\.svelte\.(js|ts)$/, "");
		var id = String(raw.id || "").trim();
		if (!id) {
			id = "project." + actionName;
		}
		var nameParts = frontendNameParts(id, actionName);
		var source = sourceMetadataForFile(file, builderName, env, providerHint);
		var descriptor = {
			id: id,
			name: raw.name || raw.label || actionName,
			localName: raw.localName || nameParts.localName,
			namespace: raw.namespace || nameParts.namespace,
			label: raw.label || raw.name || actionName,
			category: raw.category || "Svelte / Actions",
			kind: raw.kind || "frontendSharedActionDefinition",
			tag: "",
			aliases: raw.aliases && Object.prototype.toString.call(raw.aliases) === "[object Array]" ? raw.aliases.slice() : [],
			targetKinds: raw.targetKinds || ["frontendSharedActions", "frontendClientActions", "frontendBuilder"],
			acceptedPositions: raw.acceptedPositions || ["inside"],
			description: raw.description || "",
			longDescription: raw.longDescription || "",
			icon: raw.icon || "mdi:gesture-tap",
			traits: frontendActionTraits(raw),
			slots: raw.slots || {},
			insert: raw.insert || {
				id: nameParts.localName,
				kind: "sharedAction",
				action: actionName
			},
			defaults: raw.defaults || {},
			properties: raw.properties || raw.props || {},
			snippets: {},
			runtime: raw.runtime || (fileName.endsWith(".ts") ? "svelte-ts-action" : "svelte-action"),
			implementation: raw.implementation || {
				kind: fileName.endsWith(".ts") ? "svelte-ts-action" : "svelte-action",
				file: String(file.getAbsolutePath())
			},
			builder: builderName,
			target: settings.target || "",
			provider: source.provider,
			declaredProvider: raw.provider || "",
			visibility: raw.visibility || "public",
			sourceBacked: true,
			descriptorKind: "source",
			sourcePath: source.sourcePath,
			sourceRelativePath: source.sourceRelativePath || "",
			sourceOrigin: source.sourceOrigin,
			file: source.file,
			sourceWritable: source.sourceWritable
		};
		if (typeof env.resolveBlockIcon === "function") {
			env.resolveBlockIcon({
				__flowFile: String(file.getAbsolutePath())
			}, descriptor);
		}
		return descriptor;
	}

	function normalizeUiBlock(raw, file, builderName, settings, env, providerHint, traitDirs) {
		raw = env.normalizeTree(raw || {});
		var id = String(raw.id || "").trim();
		if (!id) {
			id = builderName + "." + String(file.getName()).replace(/\.uiblock\.json$/, "");
		}
		var insert = raw.insert || {};
		var label = raw.label || raw.name || id;
		var nameParts = frontendNameParts(id, label);
		var tag = raw.tag !== undefined ? String(raw.tag) : String(insert.tag || pascalCase(insert.kind || label || id));
		var aliases = raw.aliases && Object.prototype.toString.call(raw.aliases) === "[object Array]" ? raw.aliases.slice() : [];
		if (String(label).toUpperCase() === String(label) && String(label).toLowerCase() === tag.toLowerCase() && aliases.indexOf(label) === -1) {
			aliases.push(label);
		}
		var source = sourceMetadataForFile(file, builderName, env, providerHint);
		var properties = raw.properties || {};
		var traits = frontendUiBlockTraits(raw);
		var composed = typeof env.composeTraits === "function" ? env.composeTraits({ properties: properties, traits: raw.traits || traits }, traitDirs) : null;
		if (composed) {
			properties = composed.properties;
			traits = composed.traits;
		}
		var descriptor = {
			id: id,
			name: raw.name || label,
			localName: raw.localName || nameParts.localName,
			namespace: raw.namespace || nameParts.namespace,
			label: label,
			category: raw.category || "Svelte / Widgets",
			kind: raw.kind || "widget",
			tag: tag,
			aliases: aliases,
			targetKinds: raw.targetKinds || ["frontendStructure", "frontendSlot", "frontendPage", "frontendRouteLayout", "frontendComponent"],
			acceptedPositions: raw.acceptedPositions || ["inside"],
			description: raw.description || "",
			longDescription: raw.longDescription || "",
			icon: raw.icon || "mdi:view-module-outline",
			traits: traits,
			slots: raw.slots || {},
			sourceRename: raw.sourceRename,
			engineProperties: raw.engineProperties,
			effects: raw.effects || [],
			resultSchema: raw.resultSchema,
			implementation: raw.implementation,
			insert: insert,
			defaults: raw.defaults || insert,
			properties: properties,
			builder: builderName,
			target: settings.target || "",
			provider: source.provider,
			declaredProvider: raw.provider || "",
			sourceBacked: true,
			createAction: raw.createAction === true,
			descriptorKind: raw.createAction === true ? "create" : "source",
			sourcePath: source.sourcePath,
			sourceRelativePath: source.sourceRelativePath || "",
			sourceOrigin: source.sourceOrigin,
			file: source.file,
			sourceWritable: source.sourceWritable
		};
		if (typeof env.resolveBlockIcon === "function") {
			env.resolveBlockIcon({
				__flowFile: String(file.getAbsolutePath())
			}, descriptor);
		}
		return descriptor;
	}

	function frontendAuthoringDescriptor(builderName, settings, options) {
		options = options || {};
		var insert = options.insert || {};
		var nameParts = frontendNameParts(options.id || "", options.name || options.label || options.id);
		return {
			id: options.id,
			name: options.name || options.label,
			localName: nameParts.localName,
			namespace: options.namespace || nameParts.namespace,
			label: options.label || options.name || options.id,
			category: options.category || "Svelte / Structure",
			kind: options.kind || "frontendDefinition",
			tag: options.tag || "",
			aliases: options.aliases || [],
			targetKinds: options.targetKinds || [],
			acceptedPositions: options.acceptedPositions || [],
			description: options.description || "",
			icon: options.icon || "mdi:shape-outline",
			traits: arrayCopy(options.traits, []),
			slots: options.slots || {},
			insert: insert,
			defaults: options.defaults || insert,
			properties: options.properties || {},
			builder: builderName,
			target: settings.target || "",
			provider: settings.provider || "frontbuilder." + builderName,
			sourceBacked: false,
			createAction: true,
			descriptorKind: "create",
			excludedWhenChildId: options.excludedWhenChildId || "",
			sourcePath: "",
			file: "",
			sourceWritable: true
		};
	}

	function frontendAuthoringBlocksForSettings(builderName, settings, env) {
		return [frontendBuilderBootstrapDescriptor(builderName, settings, env)]
			.concat(frontendSourceDefinitionDescriptors(builderName, settings, env))
			.concat(frontendUiDescriptorsForSettings(builderName, settings, env).filter(function (descriptor) {
				return descriptor.createAction === true;
			}));
	}

	function frontendSourceDefinitionDescriptors(builderName, settings, env) {
		return [
			frontendSourceDefinitionDescriptor(builderName, settings, {
				id: "frontbuilder.svelte.flowUiBlock",
				label: "Flow UI block",
				category: "Frontend block definitions",
				kind: "frontendUiBlockDefinition",
				icon: "mdi:view-module-outline",
				traits: ["definition.uiBlock"],
				targetKinds: ["frontendBuilder", "frontendBlocks", "frontendBlockProvider", "frontendBlockNamespace"],
				acceptedPositions: ["inside"],
				description: "Creates a UI block composed of Flow blocks (<FlowComponent>), edited in the tree.",
				baseId: "project.flowUiBlock",
				directory: frontendComponentSourceDirectory(builderName, settings, env) + "/${namespacePath}",
				fileName: "${tag}.flow.svelte",
				source: frontendFlowUiBlockSourceTemplate()
			}),
			frontendSourceDefinitionDescriptor(builderName, settings, {
				id: "frontbuilder.svelte.svelteUiBlock",
				label: "Svelte UI block",
				category: "Frontend block definitions",
				kind: "frontendUiBlockDefinition",
				icon: "mdi:code-braces-box",
				traits: ["definition.uiBlock"],
				targetKinds: ["frontendBuilder", "frontendBlocks", "frontendBlockProvider", "frontendBlockNamespace"],
				acceptedPositions: ["inside"],
				description: "Creates a UI block implemented in Svelte code and described by its _meta header.",
				baseId: "project.svelteUiBlock",
				directory: frontendComponentSourceDirectory(builderName, settings, env) + "/${namespacePath}",
				fileName: "${tag}.flow.svelte",
				source: frontendUiBlockSourceTemplate("flow-svelte", "Svelte UI block")
			}),
			frontendSourceDefinitionDescriptor(builderName, settings, {
				id: "frontbuilder.svelte.svelteClientAction",
				label: "Svelte client action",
				category: "Frontend action definitions",
				kind: "frontendClientActionSourceDefinition",
				icon: "mdi:gesture-tap",
				traits: ["definition.clientAction"],
				targetKinds: ["frontendBuilder", "frontendActionBlocks", "frontendBlockProvider", "frontendBlockNamespace"],
				acceptedPositions: ["inside"],
				description: "Creates a source-backed client action implemented as a .svelte.js module.",
				baseId: "project.clientAction",
				directory: frontendActionSourceDirectory(builderName, settings, env) + "/${namespacePath}",
				fileName: "${actionName}.svelte.js",
				source: frontendClientActionSourceTemplate()
			})
		].concat(frontendTranslationSourceDefinitionDescriptors(builderName, settings, env));
	}

	function frontendTranslationSourceDefinitionDescriptors(builderName, settings, env) {
		var locales = [
			["en", "English"],
			["fr", "French"],
			["de", "German"],
			["es", "Spanish"],
			["it", "Italian"],
			["pt", "Portuguese"],
			["nl", "Dutch"],
			["pl", "Polish"],
			["ja", "Japanese"],
			["ko", "Korean"],
			["zh", "Chinese"]
		];
		return locales.map(function (entry) {
			var locale = entry[0];
			var language = entry[1];
			return frontendSourceDefinitionDescriptor(builderName, settings, {
				id: "frontbuilder.svelte.translation." + locale,
				label: language + " (" + locale + ")",
				category: "Svelte / Translations",
				kind: "frontendTranslationSourceDefinition",
				icon: "mdi:translate",
				traits: ["definition.translationSource", "source.json", "i18n.locale"],
				targetKinds: ["frontendTranslations"],
				acceptedPositions: ["inside"],
				description: "Creates the " + language + " translation catalog.",
				baseId: locale,
				directory: frontendModelSourceDirectory(builderName, settings, env) + "/src/i18n",
				fileName: "${localName}.json",
				source: "{\n}\n",
				excludedWhenChildId: "translation_" + locale
			});
		});
	}

	function frontendModelSourceDirectory(builderName, settings, env) {
		var rootPrefix = env.sourcePaths.path("frontbuilder/" + safePathSegment(builderName || "svelte")) + "/";
		var modelPath = String(settings && settings.modelPath || "");
		var rootIndex = modelPath.indexOf(rootPrefix);
		if (rootIndex >= 0) {
			modelPath = modelPath.substring(rootIndex + rootPrefix.length);
		}
		var routesIndex = modelPath.indexOf("/src/routes/");
		if (routesIndex >= 0) {
			return modelPath.substring(0, routesIndex);
		}
		if (modelPath.endsWith("/+page.flow.svelte")) {
			return modelPath.substring(0, modelPath.length - "/+page.flow.svelte".length);
		}
		return "model/" + safePathSegment(builderName || "svelte");
	}

	function frontendComponentSourceDirectory(builderName, settings, env) {
		return frontendModelSourceDirectory(builderName, settings, env) + "/src/lib/components";
	}

	function frontendActionSourceDirectory(builderName, settings, env) {
		return frontendModelSourceDirectory(builderName, settings, env) + "/src/lib/actions";
	}

	function frontendSourceDefinitionDescriptor(builderName, settings, options) {
		return frontendAuthoringDescriptor(builderName, settings, {
			id: options.id,
			label: options.label,
			category: options.category,
			kind: options.kind,
			icon: options.icon,
			traits: options.traits,
			targetKinds: options.targetKinds,
			acceptedPositions: options.acceptedPositions,
			description: options.description,
			excludedWhenChildId: options.excludedWhenChildId || "",
			insert: {
				__frontendCreateSource: {
					baseId: options.baseId,
					directory: options.directory,
					fallbackDirectory: options.fallbackDirectory || "",
					fileName: options.fileName,
					source: options.source,
					directoryOnly: options.directoryOnly === true,
					markerFile: options.markerFile || "",
					markerSource: options.markerSource || ""
				}
			},
			properties: {}
		});
	}

	// A UI block defined in Flow: its _flow header describes it for the palette, its
	// <FlowComponent> structure is edited in the tree like a page.
	function frontendFlowUiBlockSourceTemplate() {
		return [
			"<script module>",
			"  export const _flow = {",
			"    sourceVersion: 2,",
			"    kind: \"component\",",
			"    id: \"${id}\",",
			"    label: \"${tag}\",",
			"    icon: \"mdi:view-module-outline\",",
			"    description: \"\"",
			"  };",
			"</script>",
			"",
			"<FlowComponent",
			"  $$id=\"${localName}\"",
			">",
			"  <Structure />",
			"</FlowComponent>",
			""
		].join("\n");
	}

	// A UI block defined in Svelte code, described by its _meta header.
	function frontendUiBlockSourceTemplate(runtime, description) {
		return [
			"<script module>",
			"  export const _meta = {",
			"    sourceVersion: 2,",
			"    version: 1,",
			"    id: \"${id}\",",
			"    name: \"${tag}\",",
			"    label: \"${tag}\",",
			"    category: \"Project / UI blocks\",",
			"    kind: \"widget\",",
			"    tag: \"${tag}\",",
			"    icon: \"mdi:view-module-outline\",",
			"    runtime: \"" + runtime + "\",",
			"    description: \"" + description + ".\",",
			"    traits: [\"ui.block\"],",
			"    targetKinds: [\"frontendStructure\", \"frontendSlot\", \"frontendPage\", \"frontendRouteLayout\", \"frontendComponent\"],",
			"    acceptedPositions: [\"inside\"],",
			"    props: {",
			"      id: {",
			"        label: \"Id\",",
			"        kind: \"text\",",
			"        type: \"string\",",
			"        default: \"${localName}\",",
			"        description: \"Stable low-code object id.\"",
			"      },",
			"      title: {",
			"        label: \"Title\",",
			"        kind: \"text\",",
			"        type: \"string\",",
			"        default: \"${tag}\",",
			"        description: \"Visible UI block title.\"",
			"      }",
			"    },",
			"    snippets: {",
			"      children: {",
			"        label: \"Content\",",
			"        description: \"Child content rendered by the UI block.\"",
			"      }",
			"    },",
			"    insert: {",
			"      id: \"${localName}\",",
			"      kind: \"${localName}\",",
			"      tag: \"${tag}\",",
			"      title: \"${tag}\"",
			"    },",
			"    implementation: {",
			"      kind: \"" + runtime + "\",",
			"      file: \"./${fileName}\"",
			"    }",
			"  };",
			"</script>",
			"",
			"<script>",
			"  let { title = \"${tag}\", children } = $props();",
			"</script>",
			"",
			"<section>",
			"  <h2>{title}</h2>",
			"  {@render children?.()}",
			"</section>",
			""
		].join("\n");
	}


	function frontendClientActionSourceTemplate() {
		return [
			"export const _meta = {",
			"  version: 1,",
			"  id: \"${id}\",",
			"  name: \"${actionName}\",",
			"  label: \"${actionName}\",",
			"  category: \"Project / Client actions\",",
			"  kind: \"frontendSharedActionDefinition\",",
			"  icon: \"mdi:gesture-tap\",",
			"  runtime: \"svelte-action\",",
			"  description: \"Reusable Svelte client action.\",",
			"  traits: [\"ui.action\"],",
			"  targetKinds: [\"frontendSharedActions\", \"frontendClientActions\", \"frontendBuilder\"],",
			"  properties: {",
			"    parameters: {",
			"      label: \"Parameters\",",
			"      kind: \"literal\",",
			"      type: \"object\",",
			"      default: {},",
			"      description: \"Action parameters.\"",
			"    }",
			"  },",
			"  implementation: {",
			"    kind: \"svelte-action\",",
			"    file: \"./${fileName}\"",
			"  }",
			"};",
			"",
			"export function ${actionName}(node, parameters = {}) {",
			"  void parameters;",
			"  return {",
			"    update(nextParameters = {}) {",
			"      parameters = nextParameters;",
			"    },",
			"    destroy() {",
			"    }",
			"  };",
			"}",
			""
		].join("\n");
	}

	function defaultBuilderResourceRoot(builderName, settings, env) {
		function usableRoot(root) {
			if (!root || !root.isDirectory()) {
				return "";
			}
			var cli = new env.File(root, "src-builder/frontDocumentCli.ts");
			return cli.isFile() ? String(root.getAbsolutePath()) : "";
		}
		if (settings && settings.resourceRoot) {
			var configuredRoot = usableRoot(resourceRootForSettings(settings, env));
			if (configuredRoot) {
				return settings.resourceRoot;
			}
		}
		// Resolve the provider from the same referenced source roots as the catalog,
		// before considering a development-only neighboring checkout.
		if (env && typeof env.referencedProjectRoots === "function") {
			var relativeRoot = env.sourcePaths.path("frontbuilder/" + safePathSegment(builderName || "svelte"));
			var referencedRoots = env.referencedProjectRoots(relativeRoot);
			for (var index = 0; index < referencedRoots.length; index++) {
				var referencedRoot = usableRoot(new env.File(referencedRoots[index], relativeRoot));
				if (referencedRoot) {
					return referencedRoot;
				}
			}
		}
		if (String(builderName || "svelte") === "svelte" && env && typeof env.projectRootForName === "function") {
			var projectRoot = env.projectRootForName("lib_flow_frontbuilder_svelte");
			if (projectRoot) {
				var loadedRoot = usableRoot(new env.File(projectRoot, env.sourcePaths.path("frontbuilder/svelte")));
				if (loadedRoot) {
					return loadedRoot;
				}
			}
		}
		if (String(builderName || "svelte") === "svelte" && env && typeof env.engineDir === "function") {
			var engineFlowDir = env.engineDir();
			var engineProjectDir = engineFlowDir && env.projectRootFromFlowDir(engineFlowDir);
			var gitRoot = engineProjectDir && engineProjectDir.getParentFile();
			if (gitRoot) {
				var devRoot = usableRoot(new env.File(gitRoot, "c8oprj-lib-flow-frontbuilder-svelte/" + env.sourcePaths.path("frontbuilder/svelte")));
				if (devRoot) {
					return devRoot;
				}
			}
		}
		return env.sourcePaths.path("frontbuilder/svelte");
	}

	function frontendBuilderBootstrapDescriptor(builderName, settings, env) {
		settings = settings || {};
		builderName = builderName || "svelte";
		return frontendAuthoringDescriptor(builderName || "svelte", settings, {
			id: "frontbuilder.svelte.builder",
			label: "Svelte builder",
			category: "Svelte / Builders",
			kind: "frontendBuilderDefinition",
			icon: "mdi:application-braces-outline",
			traits: ["definition.frontendBuilder"],
			targetKinds: ["flowEngine", "frontends"],
			acceptedPositions: ["inside"],
			description: "Adds the Svelte frontend builder configuration to this Flow engine.",
			insert: {
				__engineMutationPath: "config.frontbuilder.svelte",
				__engineMutationOp: "merge",
				target: "svelte5",
				resourceRoot: defaultBuilderResourceRoot(builderName, settings, env),
				privateDir: "_private/svelte",
				modelPath: env.sourcePaths.path("frontbuilder/svelte/model/SvelteFrontend/src/routes/+page.flow.svelte"),
				buildOutput: "DisplayObjects/mobile"
			},
			properties: {
				target: { type: "string", readOnly: true },
				resourceRoot: { type: "string" },
				privateDir: { type: "string" },
				modelPath: { type: "string" },
				buildOutput: { type: "string" }
			}
		});
	}

	function pascalCase(value) {
		return String(value || "")
			.split(/[^A-Za-z0-9]+/)
			.filter(function (part) {
				return !!part;
			})
			.map(function (part) {
				return part.charAt(0).toUpperCase() + part.substring(1);
			})
			.join("")
			.replace(/^[^A-Za-z_]/, "_$&") || "Widget";
	}

	function safePathSegment(value) {
		var segment = String(value || "")
			.replace(/[^A-Za-z0-9_.-]/g, "_")
			.replace(/_+/g, "_")
			.replace(/^[._-]+|[._-]+$/g, "");
		return segment || "svelte";
	}

	function frontendNameParts(id, fallback) {
		var value = String(id || "").trim();
		var fallbackName = String(fallback || "Component").trim() || "Component";
		if (!value) {
			return {
				namespace: "",
				localName: fallbackName
			};
		}
		var parts = value.split(".").filter(function (part) {
			return !!part;
		});
		if (parts.length === 0) {
			return {
				namespace: "",
				localName: fallbackName
			};
		}
		return {
			namespace: parts.slice(0, Math.max(0, parts.length - 1)).join("."),
			localName: parts[parts.length - 1] || fallbackName
		};
	}

	function frontendResourceRoots(builderName, settings, env) {
		var roots = [];
		var seen = {};
		function add(file) {
			if (!file || !isDirectory(file, env)) {
				return;
			}
			var path = canonicalPath(file);
			if (seen[path]) {
				return;
			}
			seen[path] = true;
			roots.push(file);
		}
		add(projectFrontendRootForSettings(builderName, settings, env));
		if (env && typeof env.referencedProjectRoots === "function") {
			var relativeRoot = env.sourcePaths.path("frontbuilder/" + safePathSegment(builderName || "svelte"));
			env.referencedProjectRoots(relativeRoot).forEach(function (projectRoot) {
				add(new env.File(projectRoot, relativeRoot));
			});
		}
		add(resourceRootForSettings(settings, env));
		var projectRoot = env.projectDir();
		if (projectRoot) {
			add(resolveFile(projectRoot, defaultBuilderResourceRoot(builderName, settings, env), env));
		}
		return roots;
	}

	// Both catalogs consume provider source descriptors; no built-in vocabulary.
	function frontendUiDescriptorsForSettings(name, settings, env) {
		settings = settings || {};
		var roots = frontendResourceRoots(name, settings, env);
		var projectRoot = projectFrontendRootForSettings(name, settings, env);
		var traitDirs = roots.map(function (root) {
			return new env.File(new env.File(root).getParentFile().getParentFile(), "traits");
		}).filter(function (dir) { return isDirectory(dir, env); });
		var descriptors = [];
		var seen = Object.create(null);
		roots.forEach(function (root) {
			var providerHint = rootProvider(root, projectRoot, name, settings, env);
			var files = [];
			collectUiBlockFiles(new env.File(root, "ui"), env, files);
			files.forEach(function (file) {
				// A broken or duplicated descriptor is reported in the catalog; every other block keeps working.
				var descriptor;
				try {
					descriptor = normalizeUiBlock(JSON.parse(sourceForFile(file, env)), file, name, settings, env, providerHint, traitDirs);
				} catch (e) {
					descriptors.push(invalidUiDescriptor(name, settings, env, providerHint, file,
						"Invalid UI block descriptor " + String(file.getName()) + ": " + String(e && e.message || e)));
					return;
				}
				var previous = seen[descriptor.id];
				if (previous) {
					// Rhino and Node keep the declaration with the smaller source path, whatever their listing order.
					var keepNew = String(descriptor.sourcePath) < String(descriptors[previous.index].sourcePath);
					var winner = keepNew ? descriptor : descriptors[previous.index];
					var dropped = keepNew ? { descriptor: descriptors[previous.index], file: previous.file } : { descriptor: descriptor, file: file };
					if (keepNew) { descriptors[previous.index] = descriptor; seen[descriptor.id] = { index: previous.index, file: file }; }
					descriptors.push(invalidUiDescriptor(name, settings, env, providerHint, dropped.file, 'Duplicate Flow Svelte component id "'
						+ descriptor.id + '" in ' + dropped.descriptor.sourcePath + '; ' + winner.sourcePath + ' is used.'));
					return;
				}
				seen[descriptor.id] = { index: descriptors.length, file: file };
				descriptors.push(descriptor);
			});
		});
		if (roots.length && !descriptors.some(function (descriptor) { return descriptor.createAction === true; })) {
			// An older provider: without it, the creation palette would silently stay empty.
			var message = "The " + name + " provider declares no authoring descriptors (ui/authoring/*.uiblock.json): its blocks cannot be created."
				+ " This Flow engine needs lib_flow_frontbuilder_svelte 0.1.9 or later.";
			descriptors.push({ id: name + ".invalid.authoring", name: "ui/authoring", label: "Missing authoring descriptors",
				category: "Svelte / Invalid", kind: "error", targetKinds: [], description: message, icon: "mdi:alert-outline", insert: {},
				builder: name, target: settings.target || "", provider: settings.provider || "frontbuilder." + name, sourceBacked: false,
				descriptorKind: "source", sourcePath: "", file: "", sourceWritable: false, error: message });
		}
		return descriptors;
	}

	function invalidUiDescriptor(name, settings, env, providerHint, file, message) {
		var sourceInfo = sourceMetadataForFile(file, name, env, providerHint);
		return {
			id: name + ".invalid." + String(file.getName()).replace(/\.uiblock\.json$/, ""),
			name: String(file.getName()),
			label: String(file.getName()),
			category: "Svelte / Invalid",
			kind: "error",
			targetKinds: [],
			description: message,
			icon: "mdi:alert-outline",
			insert: {},
			builder: name,
			target: settings.target || "",
			provider: sourceInfo.provider,
			sourceBacked: true,
			descriptorKind: "source",
			sourcePath: sourceInfo.sourcePath,
			sourceRelativePath: sourceInfo.sourceRelativePath || "",
			sourceOrigin: sourceInfo.sourceOrigin,
			file: sourceInfo.file,
			sourceWritable: sourceInfo.sourceWritable,
			error: message
		};
	}

	function frontendBlocksForSettings(name, settings, env) {
		settings = settings || {};
		var roots = frontendResourceRoots(name, settings, env);
		var projectFrontendRoot = projectFrontendRootForSettings(name, settings, env);
		// <project>/_flow/frontbuilder/svelte -> <project>/_flow/traits of each provider.
		var traitDirs = roots.map(function (root) {
			return new env.File(new env.File(root).getParentFile().getParentFile(), "traits");
		}).filter(function (dir) { return isDirectory(dir, env); });
		var out = [];
		var seen = {};
		function addDescriptor(descriptor) {
			if (!descriptor) {
				return;
			}
			descriptor = withCommonUiProperties(descriptor);
			var id = String(descriptor.id || "");
			if (id && seen[id]) {
				return;
			}
				if (id) {
					seen[id] = true;
				}
				out.push(descriptor);
			}
		frontendUiDescriptorsForSettings(name, settings, env).filter(function (descriptor) {
			return !descriptor.createAction;
		}).forEach(addDescriptor);
		roots.forEach(function (root) {
			var providerHint = rootProvider(root, projectFrontendRoot, name, settings, env);
				var componentFiles = [];
				collectSvelteComponentFiles(new env.File(root, "components"), env, componentFiles);
				var actionFiles = [];
				collectSvelteActionFiles(new env.File(root, "actions"), env, actionFiles);
				componentFiles.forEach(function (file) {
					try {
						var source = sourceForFile(file, env);
						addDescriptor(normalizeSvelteComponent(svelteComponentMeta(source, file), file, name, settings, env, providerHint, traitDirs, raisedHandlers(source)));
					} catch (e) {
						var sourceInfo = sourceMetadataForFile(file, name, env, providerHint);
						addDescriptor({
							id: name + ".invalid." + String(file.getName()).replace(/\.flow\.svelte$|\.svelte$/, ""),
							name: String(file.getName()),
							label: String(file.getName()),
							category: "Svelte / Invalid",
							kind: "error",
							targetKinds: [],
							description: String(e && e.message || e),
							icon: "mdi:alert-outline",
							insert: {},
							builder: name,
							target: settings.target || "",
							provider: sourceInfo.provider,
							sourceBacked: true,
							descriptorKind: "source",
							sourcePath: sourceInfo.sourcePath,
							sourceRelativePath: sourceInfo.sourceRelativePath || "",
							sourceOrigin: sourceInfo.sourceOrigin,
							file: sourceInfo.file,
							sourceWritable: sourceInfo.sourceWritable,
							error: String(e && e.message || e)
						});
					}
				});
				actionFiles.forEach(function (file) {
					try {
						var source = sourceForFile(file, env);
						addDescriptor(normalizeSvelteAction(svelteMeta(source), file, name, settings, env, providerHint));
					} catch (e) {
						var sourceInfo = sourceMetadataForFile(file, name, env, providerHint);
						addDescriptor({
							id: name + ".invalid." + String(file.getName()).replace(/\.svelte\.(js|ts)$/, ""),
							name: String(file.getName()),
							label: String(file.getName()),
							category: "Svelte / Invalid",
							kind: "error",
							targetKinds: [],
							description: String(e && e.message || e),
							icon: "mdi:alert-outline",
							insert: {},
							builder: name,
							target: settings.target || "",
							provider: sourceInfo.provider,
							sourceBacked: true,
							descriptorKind: "source",
							sourcePath: sourceInfo.sourcePath,
							sourceRelativePath: sourceInfo.sourceRelativePath || "",
							sourceOrigin: sourceInfo.sourceOrigin,
							file: sourceInfo.file,
							sourceWritable: sourceInfo.sourceWritable,
							error: String(e && e.message || e)
						});
					}
				});
		});
		modelComponentsDirsForSettings(name, settings, env).forEach(function (modelComponentsDir) {
			var providerHint = projectProviderForResourceRoot(modelComponentsDir, env) || currentProjectProvider(env);
			var componentFiles = [];
			collectSvelteComponentFiles(modelComponentsDir, env, componentFiles);
			componentFiles.forEach(function (file) {
				try {
					var source = sourceForFile(file, env);
					addDescriptor(normalizeSvelteComponent(svelteComponentMeta(source, file), file, name, settings, env, providerHint, traitDirs, raisedHandlers(source)));
				} catch (e) {
					var sourceInfo = sourceMetadataForFile(file, name, env, providerHint);
					addDescriptor({
						id: name + ".invalid." + String(file.getName()).replace(/\.flow\.svelte$|\.svelte$/, ""),
						name: String(file.getName()),
						label: String(file.getName()),
						category: "Svelte / Invalid",
						kind: "error",
						targetKinds: [],
						description: String(e && e.message || e),
						icon: "mdi:alert-outline",
						insert: {},
						builder: name,
						target: settings.target || "",
						provider: sourceInfo.provider,
						sourceBacked: true,
						descriptorKind: "source",
						sourcePath: sourceInfo.sourcePath,
						sourceRelativePath: sourceInfo.sourceRelativePath || "",
						sourceOrigin: sourceInfo.sourceOrigin,
						file: sourceInfo.file,
						sourceWritable: sourceInfo.sourceWritable,
						error: String(e && e.message || e)
					});
				}
			});
		});
		return out;
	}

	function frontendCreateDescriptorsForSettings(name, settings, env) {
		settings = settings || {};
		var authoringSettings = Object.assign({}, settings, {
			provider: currentProjectProvider(env)
		});
		return frontendAuthoringBlocksForSettings(name, authoringSettings, env);
	}

	function frontendBlocksForConfig(config, env) {
		var out = [];
		var entries = frontbuilderSettings(config);
		entries.forEach(function (entry) {
			out = out.concat(frontendBlocksForSettings(entry.name, entry.settings, env));
		});
		return out;
	}

	function frontendCreateDescriptorsForConfig(config, env) {
		var out = [];
		var entries = frontbuilderSettings(config);
		if (entries.length === 0) {
			out.push(frontendBuilderBootstrapDescriptor("svelte", {
				target: "svelte5",
				provider: currentProjectProvider(env)
			}, env));
			return out;
		}
		entries.forEach(function (entry) {
			out = out.concat(frontendCreateDescriptorsForSettings(entry.name, entry.settings, env));
		});
		return out;
	}

	function fingerprintForConfig(config, env) {
		var parts = [];
		var performanceDuration = env.performanceDuration || function () {};
		var nanoTime = env.nanoTime || function () { return 0; };
		function measuredDirectoryFingerprint(kind, root, dir) {
			if (!dir || !dir.exists()) {
				return "";
			}
			var startedAt = nanoTime();
			try {
				return env.directoryFingerprint(dir);
			} finally {
				if (startedAt) {
					var provider = String(env.projectNameForRoot(root) || root.getName() || "resource")
						.replace(/[^A-Za-z0-9_.-]+/g, "_");
					performanceDuration("frontend.catalog.fingerprint." + kind + "." + provider,
						Number(nanoTime() - startedAt));
				}
			}
		}
		frontbuilderSettings(config).forEach(function (entry) {
			parts.push(entry.name);
				frontendResourceRoots(entry.name, entry.settings, env).forEach(function (root) {
					var uiDir = root ? new env.File(root, "ui") : null;
					var componentsDir = root ? new env.File(root, "components") : null;
					var actionsDir = root ? new env.File(root, "actions") : null;
					parts.push(root && root.exists() ? env.canonicalPath(root) : "");
					parts.push(measuredDirectoryFingerprint("ui", root, uiDir));
					parts.push(measuredDirectoryFingerprint("components", root, componentsDir));
					parts.push(measuredDirectoryFingerprint("actions", root, actionsDir));
				});
				modelComponentsDirsForSettings(entry.name, entry.settings, env).forEach(function (modelComponentsDir) {
					parts.push(measuredDirectoryFingerprint("model", modelComponentsDir, modelComponentsDir));
				});
			});
		if (typeof env.sourceDraftsFingerprint === "function") {
			parts.push(String(env.sourceDraftsFingerprint() || ""));
		}
		return parts.join("\n");
	}

	// What the descriptors of a builder are read from: its catalog folders and the drafts
	// (fingerprintForConfig), and the traits folders of its providers.
	function descriptorsFingerprintForSettings(name, settings, env) {
		var config = { frontbuilder: {} };
		config.frontbuilder[name] = settings || {};
		var parts = [fingerprintForConfig(config, env)];
		frontendResourceRoots(name, settings || {}, env).forEach(function (root) {
			var traits = new env.File(new env.File(root).getParentFile().getParentFile(), "traits");
			parts.push(isDirectory(traits, env) ? env.canonicalPath(traits) + ":" + env.directoryFingerprint(traits) : "");
		});
		return parts.join("\n");
	}

	function bindingSchemaAtPath(schema, segments) {
		var current = schema;
		(segments || []).forEach(function (segment) {
			if (!current || typeof current !== "object") {
				current = null;
				return;
			}
			if (segment && segment.kind === "index") {
				current = current.type === "array" ? current.items : null;
				return;
			}
			var name = segment && segment.kind === "property" ? String(segment.name || "") : "";
			var properties = current.properties || current;
			current = name && properties && properties[name] || null;
		});
		return current;
	}

	function schemaForBinding(binding, actionSchemas, iterationSchemas, iterationCollectionSchemas) {
		if (!binding || binding.mode !== "source" || !binding.source) {
			return null;
		}
		var source = binding.source;
		var schema = null;
		if (source.category === "requestable" || source.category === "action" || source.category === "fullsync") {
			schema = actionSchemas[String(source.actionId || "")];
		} else if (source.category === "iteration") {
			var scopeId = String(source.scopeId || "");
			if (source.value === "index") {
				schema = { type: "integer" };
			} else if (source.value === "iterable") {
				schema = iterationCollectionSchemas && iterationCollectionSchemas[scopeId];
			} else {
				schema = iterationSchemas[scopeId];
			}
		}
		if (source.category === "iteration" && source.value === "iterable" && binding.path && binding.path.length === 1 &&
			binding.path[0] && binding.path[0].kind === "property" && binding.path[0].name === "length") {
			return schema ? { type: "integer" } : null;
		}
		return bindingSchemaAtPath(schema, binding.path || []);
	}

	function literalSchema(value) {
		if (value === null || value === undefined) {
			return null;
		}
		if (Object.prototype.toString.call(value) === "[object Array]") {
			return {
				type: "array",
				items: value.length ? literalSchema(value[0]) || {} : {}
			};
		}
		if (typeof value === "object") {
			var properties = {};
			Object.keys(value).forEach(function (key) {
				properties[key] = literalSchema(value[key]) || {};
			});
			return { type: "object", properties: properties };
		}
		return { type: typeof value === "number" ? "number" : typeof value === "boolean" ? "boolean" : "string" };
	}

	function schemaForActionValue(value, actionSchemas, iterationSchemas, iterationCollectionSchemas) {
		if (value && value.mode === "literal") {
			return literalSchema(value.value);
		}
		return schemaForBinding(value, actionSchemas, iterationSchemas, iterationCollectionSchemas);
	}

	function schemaRichness(schema) {
		if (!schema || typeof schema !== "object") {
			return 0;
		}
		var score = schema.type && schema.type !== "unknown" ? 1 : 0;
		if (schema.items) {
			score += schemaRichness(schema.items);
		}
		Object.keys(schema.properties || {}).forEach(function (key) {
			score += 1 + schemaRichness(schema.properties[key]);
		});
		return score;
	}

	function deriveStateActionSchemas(document, actionSchemas, iterationSchemas, iterationCollectionSchemas) {
		var actions = document && document.model && document.model.clientActions || [];
		for (var pass = 0; pass < actions.length + 1; pass++) {
			var changed = false;
			actions.forEach(function (action) {
				if (!action || !action.id || actionSchemas[String(action.id)]) {
					return;
				}
				var schema = null;
				if (action.kind === "updateNumber") {
					schema = { type: "number" };
				} else if (action.kind === "setValue") {
					schema = schemaForActionValue(action.value, actionSchemas, iterationSchemas, iterationCollectionSchemas);
				} else if (action.kind === "updateList") {
					var itemSchema = schemaForActionValue(action.value, actionSchemas, iterationSchemas, iterationCollectionSchemas);
					if (action.operation === "set" && itemSchema && itemSchema.type === "array") {
						schema = itemSchema;
					} else if (itemSchema) {
						schema = { type: "array", items: itemSchema };
					}
				}
				if (!schema) {
					return;
				}
				actionSchemas[String(action.id)] = schema;
				if (action.target) {
					var target = String(action.target);
					if (!actionSchemas[target] || schemaRichness(schema) > schemaRichness(actionSchemas[target])) {
						actionSchemas[target] = schema;
					}
				}
				changed = true;
			});
			if (!changed) {
				break;
			}
		}
	}

	function schemaInfo(schema, env) {
		if (!schema) {
			return null;
		}
		var normalized = env.normalizeTree(schema);
		var leafTypes = {};
		(env.schemaLeafEntries(normalized, "") || []).forEach(function (entry) {
			if (entry && entry.path) {
				leafTypes[String(entry.path)] = String(entry.type || "unknown");
			}
		});
		var arrayPaths = env.schemaArrayPaths(normalized, "") || [];
		var arrays = {};
		arrayPaths.forEach(function (path) { arrays[String(path)] = true; });
		var paths = (env.schemaPaths(normalized, "") || []).map(function (path) {
			path = String(path);
			return {
				path: path,
				type: arrays[path] ? "array" : leafTypes[path] || env.schemaSimpleType(env.schemaAtPath(normalized, path)) || "object"
			};
		});
		return {
			schema: normalized,
			paths: paths,
			arrayPaths: arrayPaths,
			leafPaths: env.schemaLeafEntries(normalized, "") || []
		};
	}

	function bindingPathSegments(path) {
		var segments = [];
		var matcher = /([^.[\]]+)|\[(\d+)\]/g;
		var match;
		while ((match = matcher.exec(String(path || ""))) !== null) {
			segments.push(match[1] !== undefined
				? { kind: "property", name: match[1] }
				: { kind: "index", index: Number(match[2]) });
		}
		return segments;
	}

	function bindingCandidate(source, path, type, mutation, env) {
		var binding = {
			mode: "source",
			source: env.normalizeTree(source || {}),
			path: bindingPathSegments(path)
		};
		var out = {
			path: String(path || ""),
			type: String(type || "unknown"),
			binding: binding
		};
		if (mutation && mutation.path) {
			out.mutation = env.normalizeTree(mutation);
			out.mutation.value = binding;
		}
		return out;
	}

	function walkDocument(value, visitor) {
		if (!value || typeof value !== "object") {
			return;
		}
		visitor(value);
		if (Object.prototype.toString.call(value) === "[object Array]") {
			value.forEach(function (item) { walkDocument(item, visitor); });
			return;
		}
		Object.keys(value).forEach(function (key) {
			walkDocument(value[key], visitor);
		});
	}

	// A binding source as the binding editor identifies it (sourceId and sourceKey
	// of the flow-binding-editor type editor): a picker value names its sources so.
	function bindingSourceIdentity(source) {
		source = source || {};
		if (source.category === "local") {
			return String(source.name || source.ownerId || source.scopeId || "");
		}
		if (source.category === "route" || source.category === "theme" || source.category === "props") {
			return String(source.value || source.category);
		}
		return String(source.actionId || source.scopeId || source.instanceId || source.formId || source.ownerId
			|| source.name || source.path || "");
	}

	function bindingSourceKey(source) {
		source = source || {};
		return [source.category || "", bindingSourceIdentity(source), source.value || "", source.operation || "",
			source.category === "local" ? source.scopeId || "" : ""].join("|");
	}

	function bindingCandidateKey(candidate) {
		return bindingSourceKey(candidate && (candidate.source || candidate));
	}

	// The keys of the sources a binding value reads: its source, or the sources of
	// its composition, with the iteration indexes of their array positions.
	function bindingValueSourceKeys(value) {
		var keys = {};
		if (typeof value === "string") {
			var text = value.trim();
			if (text.charAt(0) !== "{") {
				return keys;
			}
			try {
				value = JSON.parse(text);
			} catch (e) {
				return keys;
			}
		}
		function add(binding) {
			if (!binding || typeof binding !== "object" || !binding.source || typeof binding.source !== "object") {
				return;
			}
			keys[bindingSourceKey(binding.source)] = true;
			(Object.prototype.toString.call(binding.path) === "[object Array]" ? binding.path : []).forEach(function (segment) {
				if (segment && segment.source && typeof segment.source === "object") {
					keys[bindingSourceKey(segment.source)] = true;
				}
			});
		}
		if (value && value.mode === "source") {
			add(value);
		} else if (value && value.mode === "expression" && Object.prototype.toString.call(value.parts) === "[object Array]") {
			value.parts.forEach(function (part) {
				if (part && part.kind === "source") {
					add(part);
				}
			});
		}
		return keys;
	}

	// The schemas the binding sources of a document read: those of its actions and of
	// its iterations. They depend only on the document revision and the action schemas.
	function bindingSchemaContext(document, actionSchemas, performanceMark) {
		performanceMark = typeof performanceMark === "function" ? performanceMark : function () {};
		actionSchemas = Object.assign({}, actionSchemas || {});
		// What is told of the result of the Flow a call names (where its paths come from, what to do while no run
		// told them), by action id, target and result key.
		var resultNotes = actionSchemas["#resultNotes"] || {};
		delete actionSchemas["#resultNotes"];
		var iterations = {};
		walkDocument(document, function (node) {
			var props = node.props || {};
			var kind = String(props.kind || node.kind || "");
			if ((kind === "each" || String(node.type || "") === "ForEach") && node.id && props.source) {
				iterations[String(node.id)] = props.source;
			}
		});
		performanceMark("frontend.enrich.iterations");
		var iterationSchemas = {};
		var iterationCollectionSchemas = {};
		function resolveIterationSchemas() {
			var pending = Object.keys(iterations).filter(function (id) { return !iterationSchemas[id]; });
			for (var pass = 0; pass < pending.length + 1 && pending.length; pass++) {
				pending = pending.filter(function (id) {
					var schema = schemaForActionValue(iterations[id], actionSchemas, iterationSchemas, iterationCollectionSchemas);
					if (!schema) {
						return true;
					}
					iterationCollectionSchemas[id] = schema;
					iterationSchemas[id] = schema.type === "array" && schema.items ? schema.items : schema;
					return false;
				});
			}
		}
		resolveIterationSchemas();
		deriveStateActionSchemas(document, actionSchemas, iterationSchemas, iterationCollectionSchemas);
		resolveIterationSchemas();
		performanceMark("frontend.enrich.schemas");
		return {
			actionSchemas: actionSchemas,
			resultNotes: resultNotes,
			iterationSchemas: iterationSchemas,
			iterationCollectionSchemas: iterationCollectionSchemas
		};
	}

	// The key an action writes a State with (its target): the storage key of the provider document.
	function bindingStateKey(source) {
		return source && source.category === "local" && source.name ? "local:" + String(source.scopeId || "") + ":" + String(source.name) : "";
	}

	function bindingCandidateSchema(candidate, context) {
		var source = candidate && (candidate.source || candidate) || {};
		var id = String(candidate && candidate.id || "");
		// A State declares its type alone (object): the action that writes it knows what it holds, as the result of
		// the Flow it calls. The richer of the two describes the State; as rich, what is written (a number in a State
		// declared object).
		var written = context.actionSchemas[bindingStateKey(source)];
		var declared = candidate && candidate.schema;
		var gain = written ? schemaRichness(written) - schemaRichness(declared) : -1;
		if (gain > 0 || gain === 0 && schemaRichness(written) > 0 && declared && written.type !== declared.type) {
			return written;
		}
		return candidate && candidate.schema || (source.category === "iteration"
			? source.value === "index"
				? { type: "integer" }
				: source.value === "iterable"
					? context.iterationCollectionSchemas[String(source.scopeId || id)]
					: context.iterationSchemas[String(source.scopeId || id)]
			// An event variable has the schema of the action whose Output (local.x) wrote it.
			: source.category === "variable" ? context.actionSchemas["local." + String(source.name || "")]
			: context.actionSchemas[String(source.actionId || id)]);
	}

	// The root type of a schema, which the picker shows with each source.
	function schemaSummary(schema, env) {
		var type = schema && typeof schema === "object" ? schema.type : undefined;
		if (type === undefined || type === null) {
			return {};
		}
		return { type: typeof type === "object" ? env.normalizeTree(type) : String(type) };
	}

	// Whether a schema lists paths below its root, as the schema paths walk them:
	// the items of an array, the properties of an object. Without, its detail
	// costs nothing and is never deferred.
	function schemaHasNestedPaths(schema, env) {
		if (!schema || typeof schema !== "object") {
			return false;
		}
		if (typeof env.schemaIsLeaf !== "function" || typeof env.schemaIsMetaKey !== "function") {
			return ["string", "number", "integer", "boolean", "null", "any"].indexOf(String(schema.type)) < 0;
		}
		if (Object.prototype.toString.call(schema) !== "[object Object]") {
			schema = env.normalizeTree(schema);
		}
		if (schema.type === "array") {
			return !!schema.items;
		}
		if (env.schemaIsLeaf(schema)) {
			return false;
		}
		var source = schema.properties || schema;
		var filterMeta = !schema.properties;
		return Object.keys(source || {}).some(function (key) {
			return !filterMeta || !env.schemaIsMetaKey(key);
		});
	}

	// The fields an enriched binding source carries. "full" is the complete
	// contract (schema, paths, array and leaf paths, one binding per path);
	// "paths" is what a picker lists (the root type and the paths); "summary" is
	// the root type alone, for a source whose paths are listed on demand.
	function bindingSourceFields(candidate, schema, env, detail) {
		if (detail === "summary") {
			return { schema: schemaSummary(schema, env), pathsDeferred: true };
		}
		var info = schemaInfo(schema, env);
		if (!info) {
			return null;
		}
		var source = candidate && (candidate.source || candidate) || {};
		var paths = info.paths;
		if (source.category === "iteration" && source.value === "iterable" && !paths.some(function (entry) { return entry.path === "length"; })) {
			paths = paths.concat({ path: "length", type: "integer" });
		}
		if (detail === "paths") {
			return { schema: schemaSummary(info.schema, env), paths: paths };
		}
		return {
			schema: info.schema,
			paths: paths,
			arrayPaths: info.arrayPaths,
			leafPaths: info.leafPaths,
			binding: {
				mode: "source",
				source: env.normalizeTree(source),
				path: []
			},
			bindings: paths.map(function (entry) {
				return bindingCandidate(source, entry.path, entry.type, candidate.mutation, env);
			})
		};
	}

	function bindingCandidateId(candidate) {
		var source = candidate && (candidate.source || candidate) || {};
		return String(candidate && candidate.id || source.actionId || source.scopeId || "");
	}

	// The schema of the value a property of a node holds: the one of its literal, or
	// the one of the binding source it reads (as the picker lists it for the node) at
	// its path. Null when nothing declares it.
	function bindingValueSchema(value, candidates, context) {
		if (!value || typeof value !== "object") {
			return null;
		}
		if (value.mode === "literal") {
			return literalSchema(value.value);
		}
		if (value.mode !== "source" || !value.source || typeof value.source !== "object") {
			return null;
		}
		var key = bindingSourceKey(value.source);
		var candidate = null;
		(Object.prototype.toString.call(candidates) === "[object Array]" ? candidates : []).forEach(function (entry) {
			if (!candidate && bindingCandidateKey(entry) === key) {
				candidate = entry;
			}
		});
		return bindingSchemaAtPath(bindingCandidateSchema(candidate || { source: value.source }, context), value.path || []);
	}

	// The fields of one item of the array a property of a node holds, as the paths
	// that name them from the item: [{ path, type }], an object by its dotted fields
	// (address.city) and no array position. nested false keeps the fields of the item
	// itself. Null when the schema of the items is unknown.
	function bindingItemPaths(value, candidates, context, env, nested) {
		var schema = bindingValueSchema(value, candidates, context);
		var info = schema && schema.type === "array" && schema.items ? schemaInfo(schema.items, env) : null;
		var paths = (info ? info.paths : []).filter(function (entry) {
			return entry.path.indexOf("[") < 0 && (nested !== false || entry.path.indexOf(".") < 0);
		});
		return paths.length ? paths : null;
	}

	// A property that describes the items of an array (the columns of a table) may
	// declare that a field of its items names a path of one item of the array a
	// sibling property holds (items.properties.<field>: kind "path", current "item",
	// sourceProperty: the rows of the table). That field gets these paths, as a
	// binding source gets its own. Without a known schema of the items the field is
	// left as it is: its editor takes a typed path.
	function describedItems(definition, props, context, env) {
		var items = definition && definition.items;
		var fields = items && items.properties;
		if (!props || !fields || typeof fields !== "object") {
			return items;
		}
		var out = null;
		Object.keys(fields).forEach(function (name) {
			var field = fields[name];
			if (!field || String(field.current || "") !== "item" || !field.sourceProperty) {
				return;
			}
			var paths = bindingItemPaths(props[String(field.sourceProperty)], definition.bindingSources, context, env, field.nested);
			if (!paths) {
				return;
			}
			if (!out) {
				out = Object.assign({}, items);
				out.properties = Object.assign({}, fields);
			}
			out.properties[name] = Object.assign({}, field, { paths: paths });
		});
		return out || items;
	}

	// A copy of a property definition whose binding sources are enriched; the
	// definition itself is not modified. options.detail "lazy" keeps the paths of
	// the sources that options.detailedKeys does not name for a later request;
	// options.candidateCache(index, key, detail, compute) may reuse their fields.
	// options.props (the properties of the node) lets the described items of the
	// definition list the paths of the items of a sibling property.
	function enrichBindingDefinition(definition, context, env, options) {
		options = options || {};
		var candidates = definition && definition.bindingSources;
		if (Object.prototype.toString.call(candidates) !== "[object Array]") {
			return definition;
		}
		var lazy = options.detail === "lazy";
		var detailedKeys = options.detailedKeys || {};
		var requestedSourceId = String(options.sourceId || "");
		var cache = typeof options.candidateCache === "function" ? options.candidateCache : null;
		var out = Object.assign({}, definition);
		out.bindingSources = candidates.map(function (candidate, index) {
			if (requestedSourceId && bindingCandidateId(candidate) !== requestedSourceId) {
				return candidate;
			}
			var schema = bindingCandidateSchema(candidate, context);
			// A source that holds the result of a Flow says where its paths come from (pathsOrigin: unknown, code,
			// learned or declared) and, while no run told them, what to do (pathsHint): its paths read from the code
			// only are listed all the same.
			var source = candidate && (candidate.source || candidate) || {};
			var note = context.resultNotes && (context.resultNotes[bindingStateKey(source)] ||
				source.category !== "local" && context.resultNotes[String(source.actionId || candidate.id || "")]);
			var hinted = note && note.origin ? Object.assign({ pathsOrigin: String(note.origin) }, note.hint ? { pathsHint: String(note.hint) } : {}) : null;
			if (!schema) {
				return hinted ? Object.assign({}, candidate, hinted) : candidate;
			}
			var key = bindingCandidateKey(candidate);
			var detail = !lazy ? "full"
				: detailedKeys[key] === true || !schemaHasNestedPaths(schema, env) ? "paths" : "summary";
			var compute = function () { return bindingSourceFields(candidate, schema, env, detail); };
			var fields = cache ? cache(index, key, detail, compute) : compute();
			return fields || hinted ? Object.assign({}, candidate, fields || {}, hinted || {}) : candidate;
		});
		var items = describedItems(definition, options.props, context, env);
		if (items !== definition.items) {
			out.items = items;
		}
		return out;
	}

	function enrichBindingSources(document, actionSchemas, env, options) {
		var performanceMark = typeof env.performanceMark === "function" ? env.performanceMark : function () {};
		// Provider documents are JSON values. Let Engine clone them through the
		// native JSON implementation so binding enrichment never mutates the
		// cached base document without paying for a full Rhino/Java normalization
		// walk on every picker reopening.
		document = env.cloneTree ? env.cloneTree(document || {}) : env.normalizeTree(document || {});
		performanceMark("frontend.enrich.clone");
		options = options || {};
		var requestedProperty = String(options.property || "");
		var requestedTargetPath = String(options.bindingTargetPath || "");
		var context = bindingSchemaContext(document, actionSchemas, performanceMark);
		var definitionOptions = {
			sourceId: options.sourceId,
			detail: options.bindingDetail,
			detailedKeys: options.detailedKeys
		};
		walkDocument(document, function (node) {
			if (requestedTargetPath && String(node.sourceMutationPath || node.frontendModelPath || "") !== requestedTargetPath) {
				return;
			}
			var definitions = node.propertyDefinitions || {};
			Object.keys(definitions).forEach(function (name) {
				if (requestedProperty && name !== requestedProperty) {
					return;
				}
				var definition = definitions[name];
				if (Object.prototype.toString.call(definition && definition.bindingSources) !== "[object Array]") {
					return;
				}
				var enriched = enrichBindingDefinition(definition, context, env,
					Object.assign({}, definitionOptions, { props: node.props }));
				definition.bindingSources = enriched.bindingSources;
				if (enriched.items !== undefined) {
					definition.items = enriched.items;
				}
			});
		});
		performanceMark("frontend.enrich.candidates");
		return document;
	}

	return {
		frontbuilderSettings: frontbuilderSettings,
		sourceMetadataForFile: sourceMetadataForFile,
			resourceRootForSettings: resourceRootForSettings,
			frontendBlocksForSettings: frontendBlocksForSettings,
			frontendCreateDescriptorsForSettings: frontendCreateDescriptorsForSettings,
			frontendBlocksForConfig: frontendBlocksForConfig,
			frontendCreateDescriptorsForConfig: frontendCreateDescriptorsForConfig,
			fingerprintForConfig: fingerprintForConfig,
			descriptorsFingerprintForSettings: descriptorsFingerprintForSettings,
			bindingSourceKey: bindingSourceKey,
			bindingValueSourceKeys: bindingValueSourceKeys,
			bindingSchemaContext: bindingSchemaContext,
			bindingItemPaths: bindingItemPaths,
			enrichBindingDefinition: enrichBindingDefinition,
			enrichBindingSources: enrichBindingSources
		};
}())
