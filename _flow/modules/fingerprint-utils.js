(function () {
	function sortedFiles(files, env) {
		if (!files) {
			return [];
		}
		files = env.Arrays.asList(files).toArray();
		files.sort(function (a, b) {
			return String(a.getName()).localeCompare(String(b.getName()));
		});
		return files;
	}

	// The version of a file, a key of the caches, by its absolute path: a canonical path cost a millisecond per file on
	// Windows (a native call per path component), 73 % of the creation of a runtime there (50 s). The same file reached
	// through another path is only a cache miss.
	function fileFingerprint(file, env) {
		if (!file) {
			return "null";
		}
		var path = String(file.getAbsolutePath());
		if (!file.exists()) {
			return "missing:" + path;
		}
		return path + "#" + file.lastModified() + ":" + file.length();
	}

	function directoryFingerprint(dir, env) {
		if (!dir) {
			return "null";
		}
		if (env.nativeDirectoryFingerprint) {
			// the same string, computed in Java when lib_flow_engine's classes are compiled
			var computed = env.nativeDirectoryFingerprint(dir);
			if (computed !== null && computed !== undefined) {
				return computed;
			}
		}
		if (!dir.exists()) {
			return "missing:" + env.canonicalPath(dir);
		}
		var root = env.canonicalPath(dir);
		var parts = [root];

		function walk(file, prefix) {
			var name = String(file.getName());
			var path = prefix ? prefix + "/" + name : name;
			if (file.isDirectory()) {
				parts.push("d:" + path + ":" + file.lastModified());
				sortedFiles(file.listFiles(), env).forEach(function (child) {
					walk(child, path);
				});
				return;
			}
			if (file.isFile()) {
				parts.push("f:" + path + ":" + file.lastModified() + ":" + file.length());
			}
		}

		sortedFiles(dir.listFiles(), env).forEach(function (file) {
			walk(file, "");
		});
		return parts.join("|");
	}

	return {
		fileFingerprint: fileFingerprint,
		directoryFingerprint: directoryFingerprint
	};
}())
