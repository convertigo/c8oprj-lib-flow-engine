(function () {
	function stripXmlPrefix(value) {
		var text = String(value || "");
		var index = text.indexOf(":");
		return index === -1 ? text : text.substring(index + 1);
	}

	function xsdScalarType(type) {
		type = stripXmlPrefix(type);
		if (type === "boolean") {
			return { type: "boolean" };
		}
		if (["byte", "short", "int", "integer", "long", "nonNegativeInteger", "positiveInteger"].indexOf(type) !== -1) {
			return { type: "integer" };
		}
		if (["decimal", "double", "float"].indexOf(type) !== -1) {
			return { type: "number" };
		}
		if (["string", "anyURI", "date", "dateTime", "time"].indexOf(type) !== -1) {
			return { type: "string" };
		}
		return null;
	}

	function childElementsByLocalName(node, localName) {
		var out = [];
		var children = node ? node.getChildNodes() : null;
		for (var i = 0; children && i < children.getLength(); i++) {
			var child = children.item(i);
			if (child.getNodeType && child.getNodeType() === 1 &&
					String(child.getLocalName ? child.getLocalName() : stripXmlPrefix(child.getNodeName())) === localName) {
				out.push(child);
			}
		}
		return out;
	}

	function descendantElementsByLocalName(node, localName) {
		var out = [];
		var children = node ? node.getChildNodes() : null;
		for (var i = 0; children && i < children.getLength(); i++) {
			var child = children.item(i);
			if (!child.getNodeType || child.getNodeType() !== 1) {
				continue;
			}
			if (String(child.getLocalName ? child.getLocalName() : stripXmlPrefix(child.getNodeName())) === localName) {
				out.push(child);
			}
			descendantElementsByLocalName(child, localName).forEach(function (match) {
				out.push(match);
			});
		}
		return out;
	}

	function attr(node, name) {
		return node && node.hasAttribute && node.hasAttribute(name) ? String(node.getAttribute(name)) : "";
	}

	function xsdAttributesSchema(complexType) {
		var attributes = descendantElementsByLocalName(complexType, "attribute");
		var properties = {};
		attributes.forEach(function (attribute) {
			var name = attr(attribute, "name");
			if (!name) {
				return;
			}
			properties[name] = xsdScalarType(attr(attribute, "type")) || { type: "string" };
		});
		return Object.keys(properties).length ? { type: "object", properties: properties } : null;
	}

	function xsdElementSchema(element, complexTypes, stack, env) {
		var type = attr(element, "type");
		var schema = xsdScalarType(type);
		if (!schema && type) {
			schema = xsdComplexTypeSchema(complexTypes[stripXmlPrefix(type)], complexTypes, stack, env);
		}
		if (!schema) {
			var inlineComplex = childElementsByLocalName(element, "complexType")[0];
			schema = inlineComplex ? xsdComplexTypeSchema(inlineComplex, complexTypes, stack, env) : { type: "unknown" };
		}
		var maxOccurs = attr(element, "maxOccurs");
		if (maxOccurs === "unbounded" || Number(maxOccurs || 1) > 1) {
			schema = { type: "array", items: schema };
		}
		return schema;
	}

	function xsdComplexTypeSchema(complexType, complexTypes, stack, env) {
		if (!complexType) {
			return null;
		}
		var name = attr(complexType, "name");
		stack = stack || {};
		if (name && stack[name]) {
			return { type: "object" };
		}
		if (name) {
			stack[name] = true;
		}
		var properties = {};
		var sequence = childElementsByLocalName(complexType, "sequence")[0];
		if (sequence) {
			childElementsByLocalName(sequence, "element").forEach(function (element) {
				var elementName = attr(element, "name");
				if (!elementName) {
					return;
				}
				properties[elementName] = env.mergeSchema(properties[elementName],
					xsdElementSchema(element, complexTypes, stack, env));
			});
		}
		var simpleContent = childElementsByLocalName(complexType, "simpleContent")[0];
		if (simpleContent) {
			var extension = childElementsByLocalName(simpleContent, "extension")[0];
			properties.text = xsdScalarType(attr(extension, "base")) || { type: "string" };
		}
		var attrs = xsdAttributesSchema(complexType);
		if (attrs) {
			properties.attr = attrs;
		}
		if (name) {
			delete stack[name];
		}
		return Object.keys(properties).length ? { type: "object", properties: properties } : { type: "unknown" };
	}

	// A Flow output schema is computed while Convertigo builds its project's XML
	// schema, on the builder's worker threads. Asking the SchemaManager for that
	// same project there waits for the lock held by the build itself.
	function insideProjectSchemaBuild() {
		var frames = new Packages.java.lang.Throwable().getStackTrace();
		for (var i = 0; i < frames.length; i++) {
			if (String(frames[i].getClassName()).indexOf("com.twinsoft.convertigo.engine.XmlSchemaBuilder") === 0) {
				return true;
			}
		}
		return false;
	}

	function learnedXsdOutputSchema(target, env, projectRoot) {
		var root = projectRoot || env.projectDir();
		if (!root || !target || !target.project || !target.connector || !target.requestable) {
			return null;
		}
		var projectName = typeof env.projectNameForRoot === "function"
			? String(env.projectNameForRoot(root) || "")
			: String(new env.File(root).getName());
		if (projectName !== String(target.project)) {
			return null;
		}
		var file = new env.File(root, "xsd/internal/" + target.connector + "/" + target.requestable + ".xsd");
		if (!file.isFile()) {
			return null;
		}
		try {
			var factory = Packages.javax.xml.parsers.DocumentBuilderFactory.newInstance();
			factory.setNamespaceAware(true);
			var document = factory.newDocumentBuilder().parse(file);
			var complexTypes = {};
			descendantElementsByLocalName(document.getDocumentElement(), "complexType").forEach(function (complexType) {
				var name = attr(complexType, "name");
				if (name) {
					complexTypes[name] = complexType;
				}
			});
			var responseDataName = target.connector + "__" + target.requestable + "ResponseData";
			return xsdComplexTypeSchema(complexTypes[responseDataName], complexTypes, {}, env);
		} catch (e) {
			return null;
		}
	}

	function outputSchema(target, env, options) {
		target = target || {};
		options = options || {};
		var projectName = String(target.project || "").trim();
		var connectorName = String(target.connector || "").trim();
		var requestableName = String(target.requestable || target.sequence || target.transaction || "").trim();
		if (!projectName || !requestableName) {
			return null;
		}
		try {
			var qname = projectName + "." + (connectorName ? connectorName + "." : "") + requestableName;
			var dbo = requestableByQName(qname, env);
			if (!dbo) {
				return null;
			}
			var className = String(dbo.getClass().getName());
			if (className === "com.twinsoft.convertigo.beans.flow.Flow") {
				return env.withProjectDir(String(dbo.getProject().getDirPath()), function () {
					var blocks = env.loadBlocks();
					var request = {
						name: String(dbo.getName()),
						flowName: String(dbo.getName()),
						flowSource: String(dbo.getFlowSource())
					};
					// Use the same effective schema as Studio, including inference
					// from learned node outputs. A Flow need not declare its result.
					// Where the schema given comes from, for who asks (options.report): the outputs the header declares,
					// a result learned from a run, or the code alone, whose types are a reading, not what a run returned.
					// A learned result that tells less than the code (a first run without rows) is not the one given.
					var report = options.report || {};
					if (typeof env.outputSchemaRequest === "function") {
						var effective = env.outputSchemaRequest(request, blocks);
						if (effective && effective.ok && effective.schema) {
							report.origin = effective.declared === true ? "declared"
								: effective.learned === true && effective.source === "learned" ? "learned" : "code";
							return effective.schema;
						}
					}
					var definition = env.parseSource(env.sourceForFlowRequest(request, blocks));
					var declaredResult = env.declaredOutputSchema(definition);
					var learnedResult = declaredResult ? null : env.readResultSchema(request, definition);
					report.origin = declaredResult ? "declared" : learnedResult ? "learned" : "code";
					return env.objectSchema(declaredResult || learnedResult || {});
				});
			}
			var learnedSchema = learnedXsdOutputSchema(target, env, String(dbo.getProject().getDirPath()));
			if (learnedSchema) {
				return learnedSchema;
			}
			try {
				if (connectorName && String(dbo.getConnector().getClass().getName()) ===
						"com.twinsoft.convertigo.beans.connectors.FullSyncConnector") {
					return null;
				}
			} catch (_ignoreConnectorType) {
			}
			// Catalogue/tree/check operations only need a contract if one is already
			// known. Never build every Flow in a legacy requestable's project here.
			// The explicit requestable.schema operation can request that expensive work.
			if (options.buildProjectSchema !== true || insideProjectSchemaBuild()) {
				return null;
			}
			var project = dbo.getProject();
			var schema = Packages.com.twinsoft.convertigo.engine.Engine.theApp.schemaManager.getSchemaForProject(project.getName());
			var xso = Packages.com.twinsoft.convertigo.engine.enums.SchemaMeta.getXmlSchemaObject(schema, dbo);
			if (!xso) {
				return null;
			}
			var document = Packages.com.twinsoft.convertigo.engine.util.XmlSchemaUtils.getDomInstance(xso);
			var jsonString = Packages.com.twinsoft.convertigo.engine.util.XMLUtils.XmlToJson(document.getDocumentElement(), true, true);
			var sample = JSON.parse(String(jsonString));
			var responseName = String(dbo.getXsdTypePrefix()) + String(dbo.getName()) + "Response";
			var output = env.readObjectPath(sample, "document." + responseName + ".response");
			if (output === undefined) {
				output = sample;
			}
			return env.unwrapDocumentSchema(env.inferSchema(output));
		} catch (e) {
			return learnedXsdOutputSchema(target, env);
		}
	}

	function listItems(values) {
		if (values === null || values === undefined) {
			return null;
		}
		if (Object.prototype.toString.call(values) === "[object Array]") {
			return values.slice(0);
		}
		if (typeof values.size === "function" && typeof values.get === "function") {
			var out = [];
			for (var i = 0; i < Number(values.size()); i++) {
				out.push(values.get(i));
			}
			return out;
		}
		return null;
	}

	function booleanValue(value) {
		return value === true || String(value).toLowerCase() === "true";
	}

	function variableSchema(variable) {
		var schema = null;
		try {
			schema = xsdScalarType(variable && variable.getSchemaType ? variable.getSchemaType() : "");
		} catch (_ignoreSchemaType) {
		}
		if (!schema) {
			try {
				var affectation = variable && variable.getTypeAffectation ? variable.getTypeAffectation() : null;
				schema = xsdScalarType(affectation && affectation.getLocalPart ? affectation.getLocalPart() : "");
			} catch (_ignoreTypeAffectation) {
			}
		}
		schema = schema || { type: "string" };
		try {
			if (variable && variable.isMultiValued && booleanValue(variable.isMultiValued())) {
				schema = { type: "array", items: schema };
			}
		} catch (_ignoreMultiValued) {
		}
		try {
			var description = variable && variable.getDescription ? String(variable.getDescription() || "").trim() : "";
			if (description) {
				schema.description = description;
			}
		} catch (_ignoreDescription) {
		}
		return schema;
	}

	function inputSchemaForVariables(variables) {
		var items = listItems(variables);
		if (items === null) {
			return null;
		}
		var properties = {};
		var required = [];
		items.forEach(function (variable) {
			var name = "";
			try {
				name = variable && variable.getName ? String(variable.getName() || "").trim() : "";
			} catch (_ignoreName) {
			}
			if (!name) {
				return;
			}
			properties[name] = variableSchema(variable);
			try {
				if (variable.isRequired && booleanValue(variable.isRequired())) {
					required.push(name);
				}
			} catch (_ignoreRequired) {
			}
		});
		var schema = {
			type: "object",
			properties: properties,
			additionalProperties: false
		};
		if (required.length) {
			schema.required = required;
		}
		return schema;
	}

	function requestableByQName(qname, env) {
		if (env && typeof env.requestableByQName === "function") {
			return env.requestableByQName(qname);
		}
		return Packages.com.twinsoft.convertigo.engine.Engine.theApp.databaseObjectsManager
			.getDatabaseObjectByQName(qname);
	}

	function inputContract(request, targetText, env) {
		request = request || {};
		var target = resolveTarget(request, targetText, env);
		if (!target || !target.project || !target.requestable) {
			return null;
		}
		try {
			var dbo = requestableByQName(targetQName(target), env);
			if (!dbo || String(dbo.getProject().getName()) !== String(target.project)) {
				return null;
			}
			if (target.connector) {
				try {
					if (String(dbo.getConnector().getName()) !== String(target.connector)) {
						return null;
					}
				} catch (_missingConnector) {
					return null;
				}
			}
			var contract = {
				target: targetPublic(target, env.currentProjectName(request))
			};
			// the contract of a target without variables keeps who may call it: a frontend calls a Public or Hidden
			// requestable only (a Private one answers "Unable to execute the requested requestable" outside the Studio).
			// A request asking the private calls alone (privateCallsOnly) does not read its variables.
			if (request.privateCallsOnly !== true) {
				// Fast authoring saves can leave the DBO's derived variable-list cache stale.
				// Synchronize Flow metadata, then read the actual children when that API is available.
				var variables = typeof dbo.getVariablesList === "function" ? dbo.getVariablesList() :
					typeof dbo.getVariables === "function" ? dbo.getVariables() : null;
				if (typeof dbo.getAllVariables === "function") variables = dbo.getAllVariables();
				contract.schema = inputSchemaForVariables(variables);
			}
			try {
				if (typeof dbo.getAccessibility === "function" && dbo.getAccessibility() !== null && dbo.getAccessibility() !== undefined) {
					contract.accessibility = String(dbo.getAccessibility());
				}
			} catch (_noAccessibility) {
			}
			try {
				if (typeof dbo.getAuthenticatedContextRequired === "function") {
					contract.authenticatedContextRequired = booleanValue(dbo.getAuthenticatedContextRequired());
				}
			} catch (_noAuthentication) {
			}
			// The inputs a Flow declares in its header, with their type and their default: what a call proposes as
			// parameters. Read from the source as it is now, an input declared since is among them. A request asking the
			// private calls alone does not read the header.
			try {
				if (request.privateCallsOnly !== true && target.kind === "flow" && typeof env.flowDeclaredInputs === "function" &&
						typeof dbo.getFlowSource === "function") {
					var declared = env.flowDeclaredInputs(String(dbo.getName()), String(dbo.getFlowSource()));
					if (declared && typeof declared === "object") {
						contract.inputs = declared;
					}
				}
			} catch (_unreadableHeader) {
			}
			return contract;
		} catch (_unavailableContract) {
			return null;
		}
	}

	// A frontend target that names no requestable: each project it may name is loaded and has none of that name (true).
	// false when it resolves, and when it cannot be told here: no Convertigo objects, a project that is not loaded, a
	// FullSync or URL Mapper target. The page warns, the call does not fail its write: the Flow may be written after it.
	function targetUnknown(request, targetText, env) {
		request = request || {};
		var text = String(targetText || "").trim();
		if (!text || text.indexOf("fs://") === 0 || text.charAt(0) === "/") {
			return false;
		}
		try {
			if (resolveTarget(request, text, env)) {
				return false;
			}
			var candidates = targetCandidates(request, text, env);
			return candidates.length > 0 && candidates.every(function (candidate) {
				return projectLoaded(candidate.project, env);
			});
		} catch (_cannotTell) {
			return false;
		}
	}

	function projectLoaded(name, env) {
		if (env && typeof env.projectLoaded === "function") {
			return env.projectLoaded(String(name)) === true;
		}
		var dbom = Packages.com.twinsoft.convertigo.engine.Engine.theApp.databaseObjectsManager;
		return !!dbom && dbom.getOriginalProjectByName(String(name), false) != null;
	}

	function targetQName(target) {
		target = target || {};
		return target.project + "." + (target.connector ? target.connector + "." : "") + target.requestable;
	}

	function targetPublic(target, currentProject) {
		var qname = targetQName(target);
		var local = target.project === currentProject
			? "." + (target.connector ? target.connector + "." : "") + target.requestable
			: qname;
		var out = {
			kind: target.kind,
			project: target.project,
			name: target.requestable,
			qname: qname,
			requestable: qname,
			localRequestable: local
		};
		if (target.connector) {
			out.connector = target.connector;
		}
		return out;
	}

	function pathParts(path, env) {
		return env.objectPathParts ? env.objectPathParts(path) : String(path || "").split(".");
	}

	function startsWithParts(parts, prefix) {
		if (!prefix.length || parts.length < prefix.length) {
			return false;
		}
		for (var i = 0; i < prefix.length; i++) {
			if (String(parts[i]) !== String(prefix[i])) {
				return false;
			}
		}
		return true;
	}

	function relativeItemPath(path, arrayPath, env) {
		var parts = pathParts(path, env);
		var prefix = pathParts(arrayPath, env);
		if (!startsWithParts(parts, prefix)) {
			return "";
		}
		var index = prefix.length;
		if (/^\d+$/.test(String(parts[index] || ""))) {
			index++;
		}
		return parts.slice(index).join(".");
	}

	function leafUnderArray(entry, arrayPath, env) {
		return relativeItemPath(entry && entry.path, arrayPath, env) !== "";
	}

	function flowScriptHints(target, arrays, leaves, currentProject, env) {
		var publicTarget = targetPublic(target, currentProject);
		var requestable = publicTarget.localRequestable || publicTarget.requestable || publicTarget.qname || "";
		var hints = {
			call: "const data = requestable.call({ requestable: " + JSON.stringify(requestable) + " });"
		};
		var arrayPath = (arrays || []).filter(function (path) {
			return String(path).indexOf(".attr") === -1;
		})[0] || (arrays || [])[0] || "";
		if (!arrayPath) {
			hints.returnObject = "return data;";
			return hints;
		}
		hints.array = "const items = " + env.flowScriptPath("data", arrayPath) + ";";
		var leaf = (leaves || []).filter(function (entry) {
			return leafUnderArray(entry, arrayPath, env) && /(^|\.)title$/.test(relativeItemPath(entry.path, arrayPath, env));
		})[0] || (leaves || []).filter(function (entry) {
			return leafUnderArray(entry, arrayPath, env) && ["name", "label"].some(function (suffix) {
				return new RegExp("(^|\\.)" + suffix + "$").test(relativeItemPath(entry.path, arrayPath, env));
			});
		})[0] || (leaves || []).filter(function (entry) {
			return leafUnderArray(entry, arrayPath, env) && entry.type === "string";
		})[0];
		if (leaf) {
			var relative = relativeItemPath(leaf.path, arrayPath, env);
			hints.sort = "const sorted = list.sort({ items, by: " + env.flowScriptPath("current", relative) + ", direction: \"asc\" });";
		}
		hints.returnObject = "return { items, count: items.length };";
		return hints;
	}

	function targetCandidates(request, targetText, env) {
		request = request || {};
		var project = env.currentProjectName(request);
		var text = String(targetText || "").trim();
		if (text.charAt(0) === ".") {
			text = project + text;
		}
		var parts = text.split(".").filter(function (part) {
			return part !== "";
		});
		var candidates = [];
		if (parts.length >= 3) {
			candidates.push({
				kind: "transaction",
				project: parts.slice(0, parts.length - 2).join("."),
				connector: parts[parts.length - 2],
				requestable: parts[parts.length - 1],
				transaction: parts[parts.length - 1]
			});
		} else if (parts.length === 2) {
			candidates.push({
				kind: "sequence",
				project: parts[0],
				requestable: parts[1],
				sequence: parts[1]
			});
		} else if (parts.length === 1 && project) {
			candidates.push({
				kind: "sequence",
				project: project,
				requestable: parts[0],
				sequence: parts[0]
			});
		}
		return candidates;
	}

	function kindForDbo(dbo, candidate) {
		var className = String(dbo.getClass().getName());
		if (className.indexOf(".transactions.") !== -1 || className.indexOf(".beans.core.Transaction") !== -1) {
			candidate.kind = "transaction";
			candidate.connector = candidate.connector || String(dbo.getConnector().getName());
			candidate.transaction = candidate.requestable;
			return candidate;
		}
		if (className === "com.twinsoft.convertigo.beans.flow.Flow") {
			candidate.kind = "flow";
			delete candidate.connector;
			candidate.sequence = candidate.requestable;
			return candidate;
		}
		if (className === "com.twinsoft.convertigo.beans.core.Sequence" || className.indexOf(".beans.sequences.") !== -1) {
			candidate.kind = "sequence";
			delete candidate.connector;
			candidate.sequence = candidate.requestable;
			return candidate;
		}
		return null;
	}

	function resolveTarget(request, targetText, env) {
		var candidates = targetCandidates(request, targetText, env);
		for (var i = 0; i < candidates.length; i++) {
			try {
				var dbo = requestableByQName(targetQName(candidates[i]), env);
				if (!dbo) {
					continue;
				}
				if (String(dbo.getProject().getName()) !== String(candidates[i].project)) {
					continue;
				}
				try {
					if (candidates[i].connector && String(dbo.getConnector().getName()) !== String(candidates[i].connector)) {
						continue;
					}
				} catch (e) {
					if (candidates[i].connector) {
						continue;
					}
				}
				var resolved = kindForDbo(dbo, candidates[i]);
				if (resolved) {
					return resolved;
				}
			} catch (e) {
			}
		}
		return null;
	}

	function matches(entry, query) {
		query = String(query || "").trim().toLowerCase();
		if (!query) {
			return true;
		}
		var haystack = [
			entry.kind,
			entry.project,
			entry.connector || "",
			entry.name,
			entry.qname,
			entry.localRequestable || ""
		].join(" ").toLowerCase();
		return query.split(/\s+/).filter(function (token) {
			return token !== "";
		}).every(function (token) {
			return haystack.indexOf(token) !== -1;
		});
	}

	function list(request, env) {
		request = request || {};
		var projectName = env.currentProjectName(request);
		if (!projectName) {
			return {
				ok: false,
				error: env.flowCodeError("MISSING_PROJECT", "requestable.list requires project or context.project.",
					"Pass the current project name.")
			};
		}
		var limit = Math.max(1, Math.min(500, Number(request.limit || 100)));
		var query = String(request.query || request.q || "").trim();
		var requestables = [];
		var bridge = Packages.com.twinsoft.convertigo.engine.flow.FlowEngineBridge;
		if (typeof bridge.requestableProjectCatalog === "function") {
			var snapshot = JSON.parse(String(bridge.requestableProjectCatalog(projectName)));
			(snapshot.children || []).forEach(function (entry) {
				if (entry.kind === "connector") {
					(entry.children || []).forEach(function (transaction) {
						requestables.push(targetPublic({ kind: "transaction", project: projectName,
							connector: entry.name, requestable: transaction.name, transaction: transaction.name }, projectName));
					});
				} else requestables.push(targetPublic({ kind: entry.kind, project: projectName, requestable: entry.name }, projectName));
			});
		} else {
			var dbom = Packages.com.twinsoft.convertigo.engine.Engine.theApp.databaseObjectsManager;
			var project = dbom.getOriginalProjectByName(projectName, false);
			var sequenceIterator = project.getSequencesList().iterator();
			while (sequenceIterator.hasNext()) {
				var sequence = sequenceIterator.next();
				var sequenceClass = String(sequence.getClass().getName());
				requestables.push(targetPublic({
					kind: sequenceClass === "com.twinsoft.convertigo.beans.flow.Flow" ? "flow" : "sequence",
					project: projectName,
					requestable: String(sequence.getName())
				}, projectName));
			}
			var connectorIterator = project.getConnectorsList().iterator();
			while (connectorIterator.hasNext()) {
				var connector = connectorIterator.next();
				var transactionIterator = connector.getTransactionsList().iterator();
				while (transactionIterator.hasNext()) {
					var transaction = transactionIterator.next();
					requestables.push(targetPublic({
						kind: "transaction",
						project: projectName,
						connector: String(connector.getName()),
						requestable: String(transaction.getName()),
						transaction: String(transaction.getName())
					}, projectName));
				}
			}
		}
		requestables = requestables.filter(function (entry) {
			return matches(entry, query);
		}).slice(0, limit);
		return {
			ok: true,
			project: projectName,
			count: requestables.length,
			requestables: requestables
		};
	}

	function schema(request, env) {
		request = request || {};
		var text = request.requestable || request.target || request.qname || request.name || "";
		if (!text) {
			return {
				ok: false,
				error: env.flowCodeError("MISSING_REQUESTABLE", "requestable.schema requires requestable.",
					"Pass for example .RSSConnector.GetFeed, .MyFlow or Project.Connector.Transaction.")
			};
		}
		var target = resolveTarget(request, text, env);
		if (!target || !target.project || !target.requestable) {
			return {
				ok: false,
				error: env.flowCodeError("UNKNOWN_REQUESTABLE", "Unknown requestable: " + text,
					"Call requestable.list first and reuse one returned qname or localRequestable. Current-project requestables start with a dot.")
			};
		}
		var report = {};
		var output = outputSchema(target, env, { buildProjectSchema: true, report: report });
		var learned = false;
		var sample;
		if (!output && request.learn === true) {
			sample = sampleOutput(target, request.input || {}, env);
			var sampleError = runtimeSampleError(sample);
			if (sampleError) {
				return {
					ok: false,
					target: targetPublic(target, env.currentProjectName(request)),
					error: env.flowCodeError("REQUESTABLE_LEARN_FAILED", sampleError,
						"Fix the safe read requestable and retry learn:true. Error responses are not valid binding schemas.")
				};
			}
			output = env.unwrapDocumentSchema(env.inferSchema(sample));
			learned = true;
		}
		if (!output) {
			return {
				ok: false,
				target: targetPublic(target, env.currentProjectName(request)),
				error: env.flowCodeError("REQUESTABLE_SCHEMA_UNAVAILABLE", "No schema available for requestable: " + text,
					"A requestable has no output schema until it has run. To see a connector transaction's output, run it with requestable-execute; a schema only matters to bind a page. Otherwise retry with learn:true when executing the requestable is safe.")
			};
		}
		output = env.objectSchema(output);
		var paths = env.schemaPaths(output, "");
		var arrayPaths = env.schemaArrayPaths(output, "");
		var leafPaths = env.schemaLeafEntries(output, "");
		var out = {
			ok: true,
			target: targetPublic(target, env.currentProjectName(request)),
			learned: learned,
			schema: output,
			paths: paths,
			arrayPaths: arrayPaths,
			leafPaths: leafPaths,
			flowScript: flowScriptHints(target, arrayPaths, leafPaths, env.currentProjectName(request), env)
		};
		if (report.origin) {
			// The schema of a Flow: "declared" by its header, "learned" from a run, or read from its "code" only.
			out.schemaOrigin = report.origin;
		}
		if (request.includeSample === true) {
			out.sample = sample;
		}
		return out;
	}

	function scalarValue(value) {
		if (value && typeof value === "object" && value.text !== undefined) {
			return value.text;
		}
		return value;
	}

	function runtimeSampleError(sample) {
		var payload = sample && sample.couchdb_output ? sample.couchdb_output : sample;
		if (!payload || typeof payload !== "object") {
			return "The requestable returned no usable object response.";
		}
		var meta = payload._c8oMeta || payload.c8oMeta;
		var statusCode = Number(scalarValue(meta && meta.statusCode));
		if (statusCode >= 400) {
			var reason = scalarValue(payload.reason) || scalarValue(meta.reasonPhrase) || "request failed";
			return "The requestable returned HTTP " + statusCode + ": " + String(reason) + ".";
		}
		if (payload.error && (payload.reason !== undefined || payload.exception !== undefined || payload.details !== undefined)) {
			var message = scalarValue(payload.message) || scalarValue(payload.reason) || scalarValue(payload.error) || "request failed";
			return "The requestable returned an error: " + String(message) + ".";
		}
		return "";
	}

	function sampleOutput(target, input, env) {
		if (!env.context) {
			env.raise("CONVERTIGO_CONTEXT_UNAVAILABLE", "requestable.schema learn:true needs a live Convertigo context.");
		}
		var request = new Packages.java.util.HashMap();
		request.put("__project", target.project);
		request.put("__context", "flow-schema-" + String(Packages.java.util.UUID.randomUUID()));
		request.put("__removeContext", "true");
		if (target.kind === "transaction") {
			request.put("__connector", target.connector);
			request.put("__transaction", target.transaction || target.requestable);
		} else {
			request.put("__sequence", target.sequence || target.requestable);
		}
		Object.keys(input || {}).forEach(function (key) {
			var value = input[key];
			request.put(String(key), value === undefined || value === null ? "" : typeof value === "string" ? value : JSON.stringify(value));
		});
		var doc = new Packages.com.twinsoft.convertigo.engine.requesters.InternalRequester(request, env.context.httpServletRequest).processRequest();
		var raw = JSON.parse(String(Packages.com.twinsoft.convertigo.engine.util.XMLUtils.XmlToJson(doc.getDocumentElement(), true)));
		return raw && raw.document !== undefined ? raw.document : raw;
	}

	return {
		outputSchema: outputSchema,
		inputContract: inputContract,
		targetUnknown: targetUnknown,
		inputSchemaForVariables: inputSchemaForVariables,
		targetQName: targetQName,
		targetPublic: targetPublic,
		list: list,
		schema: schema,
		sampleOutput: sampleOutput,
		runtimeSampleError: runtimeSampleError
	};
})();
