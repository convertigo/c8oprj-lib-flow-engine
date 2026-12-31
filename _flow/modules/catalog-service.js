(function () {
	function blockDescriptor(block, env, options) {
		var descriptor = env.blockCatalog(block);
		descriptor.blockId = descriptor.blockId || block.name;
		descriptor.namespace = env.blockNamespace(descriptor.blockId);
		descriptor.localName = descriptor.localName || env.blockLocalName(descriptor.blockId) || descriptor.blockId;
		descriptor.name = descriptor.localName;
		if (descriptor.origin === undefined) {
			descriptor.origin = block.__flowOrigin || "unknown";
		}
		if (descriptor.provider === undefined) {
			descriptor.provider = block.__flowProvider || descriptor.origin || "unknown";
		}
		if (descriptor.file === undefined) {
			descriptor.file = String(block.__flowFile || "");
		}
		if (descriptor.implementation === undefined) {
			descriptor.implementation = block.__graphDefinition ? "flow" : "javascript";
		}
		if (!descriptor.tags) {
			descriptor.tags = [];
		}
		if (descriptor["private"] === undefined && block["private"] !== undefined) {
			descriptor["private"] = block["private"] === true;
		}
		descriptor.visibility = descriptorVisibility(descriptor, block);
		if (descriptor.visibility === "private") {
			descriptor["private"] = true;
		}
		// Contract-only consumers must not materialize/download display assets
		// while validating an immutable source/dependency snapshot.
		if (!options || options.includeIcons !== false) env.resolveBlockIcon(block, descriptor);
		return descriptor;
	}

	function normalizedVisibility(value) {
		value = String(value || "").toLowerCase().trim();
		if (value === "public" || value === "internal" || value === "private") {
			return value;
		}
		return "";
	}

	function defaultVisibility(descriptor) {
		var namespace = String(descriptor.namespace || "").split(".")[0];
		var internalNamespaces = {
			asset: true,
			codex: true,
			endpoint: true,
			file: true,
			path: true,
			project: true,
			toml: true
		};
		return internalNamespaces[namespace] === true ? "internal" : "public";
	}

	function descriptorVisibility(descriptor, block) {
		if ((descriptor && descriptor["private"] === true) || (block && block["private"] === true)) {
			return "private";
		}
		var visibility = normalizedVisibility(descriptor && descriptor.visibility);
		if (visibility) {
			return visibility;
		}
		visibility = normalizedVisibility(block && block.visibility);
		if (visibility) {
			return visibility;
		}
		return defaultVisibility(descriptor || {});
	}

	function typeDescriptor(type, env) {
		var descriptor = env.normalizeTree(type || {});
		if (!descriptor.name) {
			descriptor.name = type.name;
		}
		if (descriptor.origin === undefined) {
			descriptor.origin = type.__flowOrigin || "unknown";
		}
		if (descriptor.file === undefined) {
			descriptor.file = String(type.__flowFile || "");
		}
		var baseDir = descriptor.file ? new env.File(descriptor.file).getParentFile() : env.engineDir();
		["editor", "validator", "reader", "writer", "documentation"].forEach(function (key) {
			var resource = descriptor[key];
			if (resource && typeof resource === "object" && resource.file) {
				resource.file = env.resourcePath(baseDir, resource.file);
			}
		});
		return descriptor;
	}

	function compactPropertyDescriptor(property) {
		var out = {};
		// trait: the property comes from a trait (same meaning everywhere); category: Expert settings.
		["label", "kind", "type", "literalType", "literalOptions", "items", "mode", "default", "description", "properties", "required", "additionalProperties", "enum", "keepOtherValues", "suggestions", "oneOf", "anyOf", "trait", "category"].forEach(function (key) {
			if (property && property[key] !== undefined && property[key] !== null && property[key] !== "") {
				out[key] = property[key];
			}
		});
		return out;
	}

	function compactSlotDescriptor(slot) {
		var out = {};
		["name", "label", "inline", "scope", "input", "local", "current", "error", "description", "accepts", "acceptsFrom", "params", "optional"].forEach(function (key) {
			if (slot && slot[key] !== undefined && slot[key] !== null && slot[key] !== "") {
				out[key] = slot[key];
			}
		});
		return out;
	}

	// The paths of the outputs: all of them for the contract of one block (contract: true), else at most 20 per output,
	// taken in turn from each of its branches, with the number of the others (pathsOmitted).
	var CONTRACT_PATH_LIMIT = 500;
	var LISTING_PATH_LIMIT = 20;

	function compactOutputDescriptors(descriptor, env, options) {
		var outputs = descriptor.outputs || descriptor.output || {};
		var out = {};
		if (!outputs || typeof outputs !== "object") {
			return out;
		}
		var limit = options && options.contract === true ? CONTRACT_PATH_LIMIT : LISTING_PATH_LIMIT;
		var summarize = typeof env.schemaContractSummary === "function"
			? function (schema) { return env.schemaContractSummary(schema, { limit: limit, balanced: true }); }
			: env.schemaSummary;
		if (outputs.type || outputs.properties || outputs.items) {
			out.out = summarize(outputs);
			return out;
		}
		Object.keys(outputs).sort().forEach(function (name) {
			var schema = outputs[name];
			if (schema && typeof schema === "object") {
				out[name] = summarize(schema);
			}
		});
		return out;
	}

	// options.contract: the contract of one block (flow-block-get), with its longDescription (errors, examples, guide)
	// and every output path; a listing (the compact catalog) keeps neither and says where they are.
	function compactBlockDescriptor(descriptor, env, options) {
		var contract = !!options && options.contract === true;
		var properties = {};
		Object.keys(descriptor.props || {}).sort().forEach(function (name) {
			properties[name] = compactPropertyDescriptor(descriptor.props[name]);
		});
		var outputs = compactOutputDescriptors(descriptor, env, options);
		var out = {
			blockId: descriptor.blockId,
			description: descriptor.description || ""
		};
		var longDescription = typeof descriptor.longDescription === "string" ? descriptor.longDescription.trim() : "";
		if (longDescription) {
			if (contract) {
				out.longDescription = longDescription;
			} else {
				out.more = "flow-block-get gives its longDescription (errors, examples, guide) and every output path.";
			}
		} else if (!contract && Object.keys(outputs).some(function (name) { return outputs[name] && outputs[name].pathsOmitted; })) {
			out.more = "flow-block-get gives every output path.";
		}
		if (Object.keys(properties).length > 0) {
			out.properties = properties;
		}
		if (Object.keys(outputs).length > 0) {
			out.outputs = outputs;
		}
		if (descriptor.tags && descriptor.tags.length) {
			out.tags = descriptor.tags;
		}
		if (descriptor.traits) out.traits = descriptor.traits;
		if (descriptor.uses && descriptor.uses.length) {
			out.uses = descriptor.uses;
		}
		if (descriptor.implementation) {
			out.implementation = descriptor.implementation;
		}
		if (descriptor.targets && descriptor.targets.length) {
			out.targets = descriptor.targets;
		}
		if (descriptor.effects) {
			out.effects = descriptor.effects;
		}
		if (descriptor.implementations) {
			out.implementations = descriptor.implementations;
		}
		if (descriptor["private"] === true) {
			out["private"] = true;
		}
		if (descriptor.mock === true) {
			out.mock = true;
		}
		if (descriptor.visibility && descriptor.visibility !== "public") {
			out.visibility = descriptor.visibility;
		}
		if (descriptor.slots) {
			out.slots = descriptor.slots.map(compactSlotDescriptor);
		}
		if (descriptor.additionalProperties) {
			out.additionalProperties = compactPropertyDescriptor(descriptor.additionalProperties);
		}
		return out;
	}

	function compactTypeDescriptor(type) {
		var out = {
			name: type.name,
			label: type.label || type.name,
			type: type.type || "unknown",
			origin: type.origin || "unknown",
			description: type.description || ""
		};
		if (type.editor && type.editor.component) {
			out.editor = type.editor.component;
		}
		return out;
	}

	function summaryPropertyDescriptor(property) {
		var parts = [];
		if (property && property.kind) {
			parts.push(String(property.kind));
		}
		if (property && property.type) {
			parts.push(String(property.type));
		}
		if (property && property.mode) {
			parts.push(String(property.mode));
		}
		var summary = parts.join(":") || "value";
		if (property && Array.isArray(property.enum) && property.enum.length) {
			summary += "[" + property.enum.slice(0, 8).map(function (choice) { return JSON.stringify(choice); }).join("|") +
				(property.enum.length > 8 ? "|..." : "") + "]";
		}
		return summary;
	}

	function blockSignature(descriptor) {
		var inputs = [];
		var outputs = [];
		Object.keys(descriptor.props || {}).sort().forEach(function (name) {
			var property = descriptor.props[name] || {};
			var signature = name;
			var type = summaryPropertyDescriptor(property);
			if (type && type !== "value") {
				signature += ":" + type;
			}
			if (property.mode === "write" || name === "out") {
				outputs.push(signature);
			} else {
				inputs.push(signature);
			}
		});
		return (inputs.length ? inputs.join(", ") : "-") + (outputs.length ? " -> " + outputs.join(", ") : "");
	}

	function signatureBlockDescriptor(descriptor, env) {
		var properties = {};
		Object.keys(descriptor.props || {}).sort().forEach(function (name) {
			properties[name] = summaryPropertyDescriptor(descriptor.props[name]);
		});
		var outputs = compactOutputDescriptors(descriptor, env);
		var out = {
			block: descriptor.blockId,
			sig: blockSignature(descriptor),
			desc: descriptor.description || ""
		};
		if (Object.keys(properties).length > 0) {
			out.props = properties;
		}
		if (Object.keys(outputs).length > 0) {
			out.outputs = outputs;
		}
		if (descriptor.slots) {
			out.slots = descriptor.slots.map(function (slot) {
				return slot.name;
			});
		}
		if (descriptor.additionalProperties) {
			out.additional = summaryPropertyDescriptor(descriptor.additionalProperties);
		}
		if (descriptor["private"] === true) {
			out["private"] = true;
		}
		if (descriptor.mock === true) {
			out.mock = true;
		}
		if (descriptor.visibility && descriptor.visibility !== "public") {
			out.visibility = descriptor.visibility;
		}
		return out;
	}

	function summaryBlockDescriptor(descriptor) {
		var out = {
			block: descriptor.blockId,
			sig: blockSignature(descriptor),
			desc: descriptor.description || ""
		};
		if (descriptor.slots) {
			out.slots = descriptor.slots.map(function (slot) {
				return slot.name;
			});
		}
		if (descriptor.mock === true) {
			out.mock = true;
		}
		return out;
	}

	function filterVisibleDescriptors(descriptors, options) {
		options = options || {};
		if (options.includePrivate === true) {
			return descriptors;
		}
		return descriptors.filter(function (descriptor) {
			var visibility = descriptor.visibility || (descriptor["private"] === true ? "private" : "public");
			if (visibility === "private") {
				return false;
			}
			if (visibility === "internal" && options.includeInternal !== true) {
				return false;
			}
			return true;
		});
	}

	function catalogSearchText(descriptor) {
		return [
			descriptor.blockId,
			descriptor.name,
			descriptor.localName,
			descriptor.namespace,
			descriptor.provider,
			descriptor.origin,
			descriptor.description,
			(descriptor.tags || []).join(" "),
			Object.keys(descriptor.props || {}).join(" ")
		].join(" ").toLowerCase();
	}

	function catalogQueryScore(descriptor, query) {
		query = String(query || "").toLowerCase().trim();
		if (!query) {
			return 1;
		}
		var text = catalogSearchText(descriptor);
		var blockId = String(descriptor.blockId || descriptor.name || "").toLowerCase();
		var localName = String(descriptor.localName || "").toLowerCase();
		var namespace = String(descriptor.namespace || "").toLowerCase();
		var tokens = query.split(/\s+/);
		var score = 0;
		if (blockId === query || localName === query) {
			score += 100;
		} else if (blockId.indexOf(query) !== -1) {
			score += 30;
		}
		for (var i = 0; i < tokens.length; i++) {
			var token = tokens[i];
			if (!token) {
				continue;
			}
			if (blockId === token || localName === token) {
				score += 12;
			} else if (blockId.indexOf(token) !== -1 || localName.indexOf(token) !== -1) {
				score += 8;
			} else if (namespace.indexOf(token) !== -1) {
				score += 4;
			} else if (text.indexOf(token) !== -1) {
				score += 1;
			}
		}
		return score;
	}

	function filterCatalogDescriptors(descriptors, options) {
		options = options || {};
		var query = String(options.query || options.q || "").toLowerCase().trim();
		var namespace = String(options.namespace || "").trim();
		var provider = String(options.provider || "").trim();
		var origin = String(options.origin || "").trim();
		var filtered = descriptors.filter(function (descriptor) {
			if (namespace && String(descriptor.namespace || "") !== namespace &&
					String(descriptor.namespace || "").indexOf(namespace + ".") !== 0) {
				return false;
			}
			if (provider && String(descriptor.provider || "") !== provider) {
				return false;
			}
			if (origin && String(descriptor.origin || "") !== origin) {
				return false;
			}
			if (query) {
				return catalogQueryScore(descriptor, query) > 0;
			}
			return true;
		});
		if (query) {
			filtered.sort(function (a, b) {
				var scoreDiff = catalogQueryScore(b, query) - catalogQueryScore(a, query);
				if (scoreDiff !== 0) {
					return scoreDiff;
				}
				return String(a.blockId || a.name).localeCompare(String(b.blockId || b.name));
			});
		}
		return filtered;
	}

	function pagedCatalogDescriptors(descriptors, options) {
		options = options || {};
		var offset = parseInt(String(options.cursor || "0"), 10);
		if (isNaN(offset) || offset < 0) {
			offset = 0;
		}
		var limit = parseInt(String(options.limit || "0"), 10);
		if (isNaN(limit) || limit < 0) {
			limit = 0;
		}
		if (limit === 0) {
			return {
				items: descriptors,
				total: descriptors.length,
				nextCursor: null
			};
		}
		var items = descriptors.slice(offset, offset + limit);
		return {
			items: items,
			total: descriptors.length,
			nextCursor: offset + limit < descriptors.length ? String(offset + limit) : null
		};
	}

	function engineProjectItself(env) {
		try {
			var project = env.projectDir && env.projectDir();
			var engine = env.engineDir && env.engineDir();
			if (!project || !engine) return false;
			var projectFile = typeof project.getCanonicalPath === "function" ? project : new env.File(String(project));
			return String(projectFile.getCanonicalPath()) === String(engine.getParentFile().getCanonicalPath());
		} catch (e) {
			return false;
		}
	}

	function catalogPage(blocks, options, mapper, env) {
		// A catalog restricted to one origin (the project Catalog) does not build the
		// descriptors of the other blocks (reading and parsing every core block source);
		// descriptors are still filtered below, as a block catalog may declare its origin.
		var origin = String(options && options.origin || "").trim();
		// the engine project itself: its own blocks are the core blocks, its project Catalog shows them
		var ownCore = origin === "project" && engineProjectItself(env);
		var descriptors = Object.keys(blocks).sort().filter(function (name) {
			var blockOrigin = blocks[name] && blocks[name].__flowOrigin;
			return !origin || !blockOrigin || blockOrigin === origin || ownCore && blockOrigin === "core";
		}).map(function (name) {
			return blockDescriptor(blocks[name], env, options);
		});
		descriptors = filterVisibleDescriptors(descriptors, options);
		// the origin is filtered above, own core blocks of the engine project included
		descriptors = filterCatalogDescriptors(descriptors, ownCore ? Object.assign({}, options, { origin: "" }) : options);
		var signature = {
			service: "catalog",
			revision: env.sha256Hex(JSON.stringify(descriptors.map(function (descriptor) {
				return [descriptor.blockId, descriptor.provider, descriptor.origin, descriptor.description, descriptor.tags];
			}))),
			query: String(options.query || options.q || ""),
			namespace: String(options.namespace || ""),
			provider: String(options.provider || ""),
			origin: String(options.origin || ""),
			detail: String(options.detail || options.mode || "full"),
			includePrivate: options.includePrivate === true,
			includeInternal: options.includeInternal === true,
			includeIcons: options.includeIcons !== false
		};
		var budget = env.responseBudget(options, { key: env.sha256Hex(JSON.stringify(signature)) });
		if (!budget.enabled && String(options.cursor || "").indexOf("rb1.") !== 0) {
			var page = pagedCatalogDescriptors(descriptors, options);
			return {
				blocks: page.items.map(mapper),
				total: page.total,
				nextCursor: page.nextCursor,
				partial: false
			};
		}
		var state = budget.cursor({ index: 0 });
		var offset = Math.max(0, parseInt(String(state.index || "0"), 10) || 0);
		var limit = parseInt(String(options.limit || "0"), 10);
		if (isNaN(limit) || limit < 1) {
			limit = descriptors.length || 1;
		}
		var blocksOut = [];
		var index = offset;
		for (; index < descriptors.length && blocksOut.length < limit; index++) {
			var resumeState = { index: index };
			if (!budget.shouldContinue(blocksOut.length, resumeState)) {
				break;
			}
			if (!budget.tryAdd(blocksOut, mapper(descriptors[index]), resumeState)) {
				break;
			}
		}
		return budget.finish({
			blocks: blocksOut,
			total: descriptors.length,
			nextCursor: null
		}, index < descriptors.length, { index: index });
	}

	function catalogPageFields(page) {
		return {
			partial: page.partial === true,
			warnings: page.warnings,
			responseBudget: page.responseBudget
		};
	}

	function addCatalogDocs(out, options) {
		options = options || {};
		if (options.doc !== false) {
			out.doc = "Flow palette. Use summary to discover block names, compact for typed properties, and full only when source-level metadata is required. Compact block descriptors expose typed properties under 'properties'.";
		}
		if (options.hints !== false) {
			out.hints = [
				"If you understood, call with hints=false.",
				"Natural queries are scored token-by-token, so query='requestable call transaction sequence connector' still returns requestable.call even if not every word matches.",
				"Keep calls narrow with query, namespace, provider, origin, limit and cursor. Prefer limit<=20 for discovery.",
				"After finding a candidate block, call flow-block-get for the exact block instead of requesting detail='full' for the whole palette.",
				"Use includeTypes=true or includeLibraries=true only when a compact catalog response must include type or library details.",
				"Use flow-search before palette browsing when an existing Flow example may already show the intended pattern."
			];
		}
		return out;
	}

	function summaryCatalogDefinition(blocks, options, env) {
		var page = catalogPage(blocks, options, summaryBlockDescriptor, env);
		var types = env.loadTypes();
		return addCatalogDocs(Object.assign({
			detail: "summary",
			count: page.blocks.length,
			total: page.total,
			nextCursor: page.nextCursor,
			blocks: page.blocks,
			libraryCount: env.listFlowLibraries().length,
			typeCount: Object.keys(types).length,
			next: "This is the short palette. Use query/namespace/provider to stay narrow, detail='signature' for typed signatures, flow-block-get for one block, detail='full' only for source-level details."
		}, catalogPageFields(page)), options);
	}

	function signatureCatalogDefinition(blocks, options, env) {
		var page = catalogPage(blocks, options, function (descriptor) {
			return signatureBlockDescriptor(descriptor, env);
		}, env);
		return addCatalogDocs(Object.assign({
			detail: "signature",
			count: page.blocks.length,
			total: page.total,
			nextCursor: page.nextCursor,
			blocks: page.blocks,
			next: "Use flow-block-get for one candidate block. Use flow-search first when an executable sample may show the whole pattern."
		}, catalogPageFields(page)), options);
	}

	function compactCatalogDefinition(blocks, options, env) {
		var page = catalogPage(blocks, options, function (descriptor) {
			return compactBlockDescriptor(descriptor, env);
		}, env);
		var descriptors = page.blocks;
		var includeTypes = options.includeTypes === true || String(options.includeTypes || "") === "true";
		var includeLibraries = options.includeLibraries === true || String(options.includeLibraries || "") === "true";
		var fullBlocks = includeTypes
			? filterCatalogDescriptors(filterVisibleDescriptors(Object.keys(blocks).sort().map(function (name) {
				return blockDescriptor(blocks[name], env, options);
			}), options), options)
			: [];
		return addCatalogDocs(Object.assign({
			detail: "compact",
			count: descriptors.length,
			total: page.total,
			nextCursor: page.nextCursor,
			blocks: descriptors,
			libraryCount: env.listFlowLibraries().length,
			typeCount: Object.keys(env.loadTypes()).length,
			libraries: includeLibraries ? env.listFlowLibraries() : undefined,
			types: includeTypes ? catalogTypes(fullBlocks, env.loadTypes(), env).map(compactTypeDescriptor) : undefined,
			next: "Use flow-search for examples and flow-block-get for one block. Add includeTypes=true/includeLibraries=true only when those details are needed."
		}, catalogPageFields(page)), options);
	}

	function catalogDefinition(blocks, options, env) {
		options = options || {};
		var detail = String(options.detail || options.mode || "full");
		if (detail === "summary") {
			return summaryCatalogDefinition(blocks, options, env);
		}
		if (detail === "signature") {
			return signatureCatalogDefinition(blocks, options, env);
		}
		if (detail === "compact") {
			return compactCatalogDefinition(blocks, options, env);
		}
		var page = catalogPage(blocks, options, function (descriptor) { return descriptor; }, env);
		var descriptors = page.blocks;
		var typeDescriptors = env.loadTypes();
		var requestedOrigin = String(options.origin || "").trim();
		if (requestedOrigin) {
			var filteredTypeDescriptors = {};
			Object.keys(typeDescriptors || {}).forEach(function (name) {
				var descriptor = typeDescriptor(typeDescriptors[name], env);
				if (String(descriptor.origin || "") === requestedOrigin) {
					filteredTypeDescriptors[name] = typeDescriptors[name];
				}
			});
			typeDescriptors = filteredTypeDescriptors;
		}
		var groups = [];
		function groupLabel(provider, origin) {
			if (provider) {
				return provider;
			}
			if (origin === "core") {
				return "lib_flow_engine";
			}
			if (origin === "project") {
				return "Project";
			}
			return "Libraries";
		}
		function groupOrder(origin) {
			if (origin === "core") {
				return 0;
			}
			if (origin === "project") {
				return 1;
			}
			return 2;
		}
		descriptors.forEach(function (block) {
			var origin = block.origin || "unknown";
			var provider = block.provider || origin;
			var group = null;
			for (var i = 0; i < groups.length; i++) {
				if (groups[i].provider === provider) {
					group = groups[i];
					break;
				}
			}
			if (!group) {
				group = {
					origin: origin,
					provider: provider,
					name: groupLabel(provider, origin),
					order: groupOrder(origin),
					blocks: []
				};
				groups.push(group);
			}
			group.blocks.push(block);
		});
		if (env.projectDir()) {
			var hasProjectGroup = false;
			var projectProvider = env.flowProviderName(new env.File(env.projectDir(), env.sourcePaths.root), "project");
			for (var i = 0; i < groups.length; i++) {
				// a group of that provider already there (the engine project itself, whose blocks are the core group)
				if (groups[i].origin === "project" || groups[i].provider === projectProvider) {
					hasProjectGroup = true;
					break;
				}
			}
			if (!hasProjectGroup) {
				groups.push({
					origin: "project",
					provider: projectProvider,
					name: groupLabel(projectProvider, "project"),
					order: groupOrder("project"),
					blocks: []
				});
			}
		}
		groups.sort(function (a, b) {
			return a.order - b.order || a.name.localeCompare(b.name);
		});
		groups.forEach(function (group) {
			delete group.order;
		});
		return addCatalogDocs(Object.assign({
			detail: "full",
			count: descriptors.length,
			total: page.total,
			nextCursor: page.nextCursor,
			blocks: descriptors,
			groups: groups,
			libraries: options.includeLibraries === false ? [] : env.listFlowLibraries(),
			types: catalogTypes(descriptors, typeDescriptors, env)
		}, catalogPageFields(page)), options);
	}

	function inferredTypeDescriptor(name) {
		return {
			name: name,
			label: name,
			icon: "mdi:form-textbox",
			origin: "inferred",
			description: "Inferred property type. Add a Flow type descriptor to provide docs, validation and editor resources.",
			inferred: true,
			uses: []
		};
	}

	function catalogTypes(blocks, types, env) {
		var byName = {};
		Object.keys(types || {}).sort().forEach(function (name) {
			var descriptor = typeDescriptor(types[name], env);
			descriptor.uses = [];
			byName[descriptor.name] = descriptor;
		});
		(blocks || []).forEach(function (block) {
			Object.keys(block.props || {}).forEach(function (propName) {
				var prop = block.props[propName] || {};
				var name = String(prop.kind || prop.type || "unknown");
				if (!byName[name]) {
					byName[name] = inferredTypeDescriptor(name);
				}
				if (!byName[name].type && prop.type) {
					byName[name].type = String(prop.type || "");
				}
				byName[name].uses.push({
					block: block.blockId || block.name,
					property: propName,
					type: String(prop.type || ""),
					mode: String(prop.mode || ""),
					file: String(block.file || "")
				});
			});
		});
		return Object.keys(byName).sort().map(function (name) {
			return byName[name];
		});
	}

	return {
		blockDescriptor: blockDescriptor,
		filterVisibleDescriptors: filterVisibleDescriptors,
		typeDescriptor: typeDescriptor,
		compactBlockDescriptor: compactBlockDescriptor,
		signatureBlockDescriptor: signatureBlockDescriptor,
		compactTypeDescriptor: compactTypeDescriptor,
		summaryBlockDescriptor: summaryBlockDescriptor,
		summaryPropertyDescriptor: summaryPropertyDescriptor,
		blockSignature: blockSignature,
		catalogDefinition: catalogDefinition,
		catalogTypes: catalogTypes
	};
}())
