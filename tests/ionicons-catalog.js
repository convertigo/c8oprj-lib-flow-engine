// The icons of the pages, for their picker: the Ionicons package the frontend builder carries, drawn in the
// Studio tint, without the sharp ones; nothing when it is not installed.
var engineDir = new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsoluteFile();
var FileUtils = Packages.org.apache.commons.io.FileUtils;
var service = eval(String(FileUtils.readFileToString(new java.io.File(engineDir, "modules/icon-service.js"), "UTF-8")));
var root = Packages.java.nio.file.Files.createTempDirectory("flow-ionicons-").toFile();
function assertTrue(value, message) { if (!value) throw new Error(message); }
function env(directory) {
	return {
		File: java.io.File, FileUtils: FileUtils, Arrays: java.util.Arrays, Base64: java.util.Base64,
		sourcePaths: { root: "_flow", path: function (relative) { return "_flow/" + relative; } },
		engineDir: function () { return new java.io.File(root, "engine/_flow"); },
		projectDir: function () { return new java.io.File(root, "app"); },
		ioniconsDir: function () { return directory; },
		canonicalPath: function (file) { return String(file.getCanonicalPath()); }
	};
}
try {
	var icons = new java.io.File(root, "ionicons/dist/svg");
	["heart", "heart-outline", "heart-sharp", "logo-github"].forEach(function (name) {
		FileUtils.writeStringToFile(new java.io.File(icons, name + ".svg"),
			'<svg xmlns="http://www.w3.org/2000/svg"><path stroke="currentColor"/></svg>', "UTF-8");
	});
	var found = service.iconCatalogRequest({ provider: "ionicons", limit: 1500 }, env(icons));
	assertTrue(found.icons.map(function (icon) { return icon.id; }).join() === "heart,heart-outline,logo-github", "the names of the icons: " + JSON.stringify(found));
	var drawing = String(new java.lang.String(java.util.Base64.getDecoder().decode(found.icons[0].iconData.replace(/^.*base64,/, "")), "UTF-8"));
	assertTrue(/<svg fill="#[0-9a-f]+"/.test(drawing) && drawing.indexOf("currentColor") < 0, "an icon is drawn in the tint: " + drawing);
	assertTrue(service.iconCatalogRequest({ provider: "ionicons", query: "git" }, env(icons)).count === 1, "a word finds an icon");
	assertTrue(service.iconCatalogRequest({ provider: "ionicons" }, env(new java.io.File(root, "none"))).count === 0, "not installed, no icon");
	print("ionicons-catalog: OK");
} finally {
	FileUtils.deleteDirectory(root);
}
