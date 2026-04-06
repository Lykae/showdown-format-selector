let defaultFormat = localStorage.getItem("default_showdown_format");

if (defaultFormat != null) {
	let formatSelect = document.querySelector("[name=format]");
	formatSelect.value = defaultFormat;
	formatSelect.dispatchEvent(new Event("change"));
}

let battleButton = document.querySelector("[name=search]");
battleButton.onclick = function() {
	let formatSelect = document.querySelector("[name=format]");
	localStorage.setItem("default_showdown_format", formatSelect.value);
}