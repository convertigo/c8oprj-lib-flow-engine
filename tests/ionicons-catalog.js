// The icons of the pages, for their picker: the Ionicons package a referenced frontend library carries, drawn in the
// Studio tint, without the sharp ones; nothing when no library carries it.
var engineDir = new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsoluteFile();
var FileUtils = Packages.org.apache.commons.io.FileUtils;
var service = eval(String(FileUtils.readFileToString(new java.io.File(engineDir, "modules/icon-service.js"), "UTF-8")));
var root = Packages.java.nio.file.Files.createTempDirectory("flow-ionicons-").toFile();
function assertTrue(value, message) { if (!value) throw new Error(message); }
function env(references) {
	return {
		File: java.io.File, FileUtils: FileUtils, Arrays: java.util.Arrays, Base64: java.util.Base64,
		sourcePaths: { root: "_flow", path: function (relative) { return "_flow/" + relative; } },
		engineDir: function () { return new java.io.File(root, "engine/_flow"); },
		projectDir: function () { return new java.io.File(root, "app"); },
		iconReferenceRoots: function () { return references; },
		canonicalPath: function (file) { return String(file.getCanonicalPath()); }
	};
}
try {
	var library = new java.io.File(root, "library");
	["heart", "heart-outline", "heart-sharp", "logo-github"].forEach(function (name) {
		FileUtils.writeStringToFile(new java.io.File(library, "_flow/frontbuilder/svelte/node_modules/ionicons/dist/svg/" + name + ".svg"),
			'<svg xmlns="http://www.w3.org/2000/svg"><path stroke="currentColor"/></svg>', "UTF-8");
	});
	var found = service.iconCatalogRequest({ provider: "ionicons", limit: 1500 }, env([library]));
	assertTrue(found.icons.map(function (icon) { return icon.id; }).join() === "heart,heart-outline,logo-github", "the names of the icons: " + JSON.stringify(found));
	var drawing = String(new java.lang.String(java.util.Base64.getDecoder().decode(found.icons[0].iconData.replace(/^.*base64,/, "")), "UTF-8"));
	assertTrue(/<svg fill="#[0-9a-f]+"/.test(drawing) && drawing.indexOf("currentColor") < 0, "an icon is drawn in the tint: " + drawing);
	assertTrue(service.iconCatalogRequest({ provider: "ionicons", query: "git" }, env([library])).count === 1, "a word finds an icon");
	assertTrue(service.iconCatalogRequest({ provider: "ionicons" }, env([])).count === 0, "no library, no icon");
	print("ionicons-catalog: OK");
} finally {
	FileUtils.deleteDirectory(root);
}
