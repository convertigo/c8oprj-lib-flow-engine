(function () {
	var engineProperties = {
		// Harmonised with Convertigo objects: Name, Comment, Is active, Output. One
		// category vocabulary for every surface: "Base properties" and "Expert" are
		// editable, "Information" is read-only. No technical prefix in a label.
		id: { label: "Name", category: "Information", description: "Node name inside its Flow. Rename it with Rename: references in the same source follow, and a rename that would break another source is refused.", kind: "text", type: "string", readOnly: true, definitionPath: "id" },
		out: { label: "Output", category: "Base properties", description: "Variable that receives the result of the block, for example local.result.", kind: "path", type: "string", mode: "write", definitionPath: "out" },
		// Every host displays the same declared property; no native-row fallback.
		comment: { label: "Comment", category: "Base properties", description: "Free comment about this node.", kind: "text", type: "string", "default": "", definitionPath: "comment" },
		disabled: { label: "Is active", category: "Base properties", description: "Uncheck to skip this node and its children at runtime.", kind: "boolean", type: "boolean", "default": false, invert: true, definitionPath: "disabled" }
	};
	Object.keys(engineProperties).forEach(function (key) { Object.freeze(engineProperties[key]); });
	Object.freeze(engineProperties);
	function enginePropertiesFor(node, outputs) {
		// a comment is its text
		if (node && node.block === "comment") return { comment: Object.assign({}, engineProperties.comment, { description: "Text of this comment." }) };
		var fields = {};
		Object.keys(engineProperties).forEach(function (name) {
			fields[name] = Object.assign({}, engineProperties[name]);
		});
		var result = outputs && outputs.out;
		// The provider knows the destinations in scope (e.g. the page states of a frontend action).
		if (result && result.editorContext) {
			fields.out.editorContext = result.editorContext;
		}
		if (!result || result.hidden || result.expert) {
			// Never make an existing assignment inaccessible when a contract changes.
			fields.out.hidden = (!result || result.hidden === true) && !(node && node.out);
			fields.out.category = "Expert";
		}
		return fields;
	}
	function nodePath(node) {
		return node && (node.uid || node.id || node.name) ? String(node.uid || node.id || node.name) : "";
	}

	// Business values live in node.props; id/disabled/comment/out are engine fields.
	function nodeProps(node) {
		var props = Object.create(null);
		var source = node && node.props;
		if (source) {
			Object.keys(source).forEach(function (key) { props[key] = source[key]; });
		}
		return props;
	}

	function nodeOutputPath(node) {
		return node ? node.out : undefined;
	}

	function isFlowNodeLike(value) {
		return value && typeof value === "object" && Object.prototype.toString.call(value) !== "[object Array]" &&
			(value.block !== undefined || value.id !== undefined || value.uid !== undefined || value.props !== undefined);
	}

	function canonicalFlowNode(node, env) {
		// normalizeTree already copies the complete value. Never flatten business
		// properties into the node identity, or infer nodes inside business arrays.
		return env.normalizeTree(node || {});
	}

	function canonicalFlowDefinition(definition, env) {
		var out = env.normalizeTree(definition || {});
		if (out.flow && Object.prototype.hasOwnProperty.call(out.flow, "config") &&
				(!out.flow.config || Object.prototype.toString.call(out.flow.config) !== "[object Object]")) {
			var error = new Error("_flow.config must be an object of literal defaults.");
			error.code = "FLOW_CONFIG_OBJECT_REQUIRED";
			throw error;
		}
		// The v3 prototype lowers to v2 nodes while retaining the authoring version.
		if (out.flow && out.flow.sourceVersion !== undefined && out.flow.sourceVersion !== 2 && out.flow.sourceVersion !== 3) {
			var versionError = new Error("Unsupported Flow sourceVersion: " + out.flow.sourceVersion);
			versionError.code = "FLOW_SOURCE_VERSION_UNSUPPORTED";
			versionError.hint = "Flow sources use sourceVersion 2 or the FlowScript v3 prototype.";
			throw versionError;
		}
		if (Object.prototype.toString.call(out.nodes) === "[object Array]") {
			out.nodes = out.nodes.map(function (node) {
				return canonicalFlowNode(node, env);
			});
		}
		if (Object.prototype.toString.call(out.helpers) === "[object Array]") {
			out.helpers = out.helpers.map(function (helper) {
				helper = env.normalizeTree(helper || {});
				if (Object.prototype.toString.call(helper.nodes) === "[object Array]") {
					helper.nodes = helper.nodes.map(function (node) {
						return canonicalFlowNode(node, env);
					});
				}
				return helper;
			});
		}
		return out;
	}

	// The steps of a chain, input.items.filter(…).map(…), hand their value over in a local no author names, local.__chain1.
	// The list a step of a chain works on, as an expression; undefined for another node.
	var CHAINED = /^local\.__chain\d+$/;
	function chainSource(node) {
		var block = String(node && node.block || ""), props = node && node.props || {}, out = String(block === "set" ? props.path : node && node.out || "");
		var read = block === "set" ? props.value : /^list\./.test(block) ? props.items : undefined;
		if (typeof read !== "string") return undefined;
		read = read.replace(/^\$\{([\s\S]*)\}$/, "$1");
		if (block === "set") read = (/^local\.__chain\d+(?=\.[A-Za-z_$][\w$]*\([\s\S]*\)$)/.exec(read) || [])[0];
		return read && (CHAINED.test(out) || CHAINED.test(read)) ? read : undefined;
	}

	// What runs for a step of a chain that is not active: its list goes through, as if the step was absent. Null for a
	// node that merely does not run.
	function passedOver(node) {
		var source = chainSource(node);
		if (!source) return null;
		var passed = Object.assign({}, node, { block: "set", props: { path: node.block === "set" ? node.props.path : node.out, value: "${" + source + "}" } });
		delete passed.disabled;
		delete passed.out;
		return passed;
	}

	return {
		passedOver: passedOver,
		engineProperties: engineProperties,
		enginePropertiesFor: enginePropertiesFor,
		nodePath: nodePath,
		nodeProps: nodeProps,
		nodeOutputPath: nodeOutputPath,
		isFlowNodeLike: isFlowNodeLike,
		canonicalFlowNode: canonicalFlowNode,
		canonicalFlowDefinition: canonicalFlowDefinition
	};
}())
