(function () {
	return {
		// Only the amounts the step sets: "add 7 days to local.day"
		displayName: function (node) {
			var props = node && node.props || {};
			var amounts = ["years", "months", "days", "hours", "minutes"].filter(function (unit) {
				return props[unit] !== undefined && props[unit] !== "" && props[unit] !== 0;
			}).map(function (unit) { return flowSummary.value(props[unit]) + " " + (Number(props[unit]) === 1 ? unit.slice(0, -1) : unit); });
			return "add " + (amounts.join(" ") || "nothing") + " to " + (flowSummary.value(props.value) || "an empty date");
		}
	};
}())
