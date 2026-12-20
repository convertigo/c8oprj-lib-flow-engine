// The human Build panel discovers opaque commands through the runtime descriptor.
var File = java.io.File;
var FileUtils = Packages.org.apache.commons.io.FileUtils;
var source = String(FileUtils.readFileToString(new File(arguments[0], "Engine.js"), "UTF-8"));
function assert(value, message) { if (!value) throw new Error(message); }
function extract(name, next) {
	var start = source.indexOf("function " + name + "(");
	var end = source.indexOf("\n\tfunction " + next + "(", start);
	assert(start >= 0 && end > start, name + " must remain extractable");
	return eval("(" + source.substring(start, end).trim() + ")");
}
var contextMenuItem = extract("contextMenuItem", "contextNodeToggle");
var frontendBuilderCommands = extract("frontendBuilderCommands", "frontendStudioBuilders");
var frontendStudioBuilders = extract("frontendStudioBuilders", "contextMenuRequest");
function projectEngineDefinitionForRequest(request) { return request.engineDefinition; }
function frontendCatalogService() {
	return { frontbuilderSettings: function (config) {
		return Object.keys(config.frontbuilder || {}).map(function (key) {
			return { name: key, settings: config.frontbuilder[key] };
		});
	} };
}
function frontendModelPath(request, info) {
	assert(!request.sourcePath && !request.sourceFile, "A selected page cannot override builder admission");
	assert(!request.targetObject.info, "Selected node source hints cannot override the builder model");
	return info.settings.modelPath;
}
function sourceView(request) { return { isFile: function (path) { return request.effectiveFiles.indexOf(path) >= 0; } }; }
function frontendDevEntry(request, info) {
	return request.activeBuilders.indexOf(info.name) >= 0 ? { status: "running", url: "http://127.0.0.1:28080/convertigo/gw/ticket/" } : null;
}
function frontendBuiltUrl(request) { return "http://127.0.0.1:28080/convertigo/projects/Project/built-output/"; }
function frontendProjectRootFile(request) { return "project-root"; }
function frontendBuildOutputBuilt(projectRoot, buildOutput) { return projectRoot === "project-root" && buildOutput === "built-output"; }
// The check of the calls is the one of the engine; only the service that reads the model is given here: the model of
// the customer application cannot be read (its check throws), the admin application calls a private Flow.
var frontendBuilderPrivateCalls = extract("frontendBuilderPrivateCalls", "frontendBuildOutputBuilt");
var checkedBuilders = [];
function withProjectDir(directory, work) {
	assert(directory === "project-dir", "The check reads the project of the request");
	return work();
}
function flowTreeServiceEnv() { return {}; }
function flowTreeService() {
	return { frontendPrivateCalls: function (request, settings) {
		checkedBuilders.push(settings.modelPath);
		if (settings.modelPath === "draft-only/+page.flow.svelte") {
			throw new Error("The model cannot be read");
		}
		return [{ requestable: "Project.Replay", sources: ["admin/+page.flow.svelte"] }];
	} };
}
var request = {
	projectDir: "project-dir",
	root: { kind: "engine", qname: "Project.CustomEngine" },
	targetObject: { kind: "frontendRoutePage", info: { sourcePath: "other/+page.flow.svelte" } },
	sourcePath: "other/+page.flow.svelte", sourceFile: "other/+page.flow.svelte",
	engineDefinition: { config: { frontbuilder: {
		customer: { modelPath: "draft-only/+page.flow.svelte" },
		admin: { modelPath: "admin/+page.flow.svelte", buildOutput: "built-output" },
		removed: { modelPath: "removed/+page.flow.svelte" }
	} } },
	effectiveFiles: ["draft-only/+page.flow.svelte", "admin/+page.flow.svelte"],
	activeBuilders: ["admin"]
};
var builders = frontendStudioBuilders(request);
assert(builders.length === 3, "All configured builders, not hardcoded conventional names");
assert(builders[0].state.built === false && builders[1].state.built === true,
	"Each builder tells whether its own production output holds a build");
assert(builders[0].target === "Project.CustomEngine", "Action target uses the supplied identity");
assert(builders[0].commands.serve.payload.builder === "customer", "Commands retain builder selection");
assert(builders[0].available && builders[0].commands.build.enabled, "Draft-only model is available");
assert(builders[1].state.serving && builders[1].commands.build.enabled,
	"Production stays enabled while Dev is active, as in the context menu");
assert(builders[1].state.url === "http://127.0.0.1:28080/convertigo/gw/ticket/"
	&& builders[1].state.productionUrl === "http://127.0.0.1:28080/convertigo/projects/Project/built-output/",
	"A serving builder gives the address of its development server and of its built application, to share");
assert(builders[0].state.url === "" && builders[0].state.productionUrl === "",
	"A builder neither serving nor built has no address to share");
assert(builders[1].commands.open.enabled && builders[1].commands.stop.enabled,
	"An active Dev server can be opened or stopped");
assert(!builders[2].available && !builders[2].commands.serve.enabled,
	"Removed models are not enabled merely because a saved source existed");
assert(checkedBuilders.length === 0 && !("privateCalls" in builders[1].state),
	"The menu of a page, asked at each selection, does not check the calls of the applications");
request.targetObject = { kind: "engine", qname: "Project.CustomEngine" };
builders = frontendStudioBuilders(request);
assert(checkedBuilders.length === 0 && !("privateCalls" in builders[1].state),
	"The menu of the engine, which may be kept with its sources, does not tell calls whose accessibility changes without them");
request.targetObject = { kind: "frontendBuilder", type: "admin", path: "frontends.builder_admin" };
builders = frontendStudioBuilders(request);
assert(checkedBuilders.join() === "draft-only/+page.flow.svelte,admin/+page.flow.svelte",
	"The menu of a builder checks each available application: " + checkedBuilders);
assert(builders[1].state.privateCalls.length === 1 && builders[1].state.privateCalls[0].requestable === "Project.Replay"
	&& builders[1].state.serving && builders[1].state.built,
	"Its state tells the private requestables the application calls, beside what it told");
assert(builders.length === 3 && builders[0].available && builders[0].commands.build.enabled && !("privateCalls" in builders[0].state),
	"A check that fails leaves the menu and the builder as they are, without the list");
assert(!("privateCalls" in builders[2].state), "An application without a model tells no list");
request.root.kind = "flow";
assert(frontendStudioBuilders(request).length === 0, "Backend flows do not advertise frontend builders");
print("frontend-studio-builder OK");
