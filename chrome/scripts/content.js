(() => {
	"use strict";

	const storageKey = "showdown_last_selection";
	const toFormatId = value => String(value).split("@@@")[0].toLowerCase().replace(/[^a-z0-9]+/g, "");
	const report = (message, error) => console.warn(`[Showdown Format Selector] ${message}`, error ?? "");
	let applying = false;

	function choose(button, value) {
		button.value = value;
		button.dispatchEvent(new Event("change"));
	}

	// Preact client (play.pokemonshowdown.com since 2026).
	const newClient = {
		formSelector: "#room- .mainmenu-left form",
		detect: () => typeof PS !== "undefined" && !!PS.mainmenu,
		form() {
			const form = document.querySelector(this.formSelector);
			return form?.querySelector('button[name="format"][data-selecttype="search"]') ? form : null;
		},
		// The offline/"Connecting..." form has no submit button.
		connected: form => !!form.querySelector('button[type="submit"]'),
		teams: () => PS.teams.list,
		isBox: team => team.isBox,
		teamFromValue: value => PS.teams.byKey[value],
		setFormat(form, formatId) {
			choose(form.querySelector('button[name="format"]'), formatId);
			// Normally closing the dropdown triggers this parent render.
			PS.mainmenu.update(null);
		},
		setTeam(form, team) {
			choose(form.querySelector('button[name="team"]'), team.key);
		},
	};

	// Backbone/jQuery client (/oldclient).
	const oldClient = {
		formSelector: 'form.battleform[data-search="1"]',
		detect: () => !!window.app?.rooms?.[""] && !!window.FormatPopup && !!window.TeamPopup &&
			Array.isArray(window.Storage?.teams),
		form() {
			return document.querySelector(this.formSelector);
		},
		connected: form => {
			const search = form.querySelector('button[name="search"]');
			return !!search && !search.classList.contains("disabled");
		},
		teams: () => window.Storage.teams,
		isBox: team => team.capacity === 24,
		teamFromValue: value => value === "" ? undefined : window.Storage.teams[Number(value)],
		setFormat(form, formatId) {
			// Reuse the format popup's handler so the team and rule options update too.
			FormatPopup.prototype.selectFormat.call({
				$form: $(form), sourceEl: $(form.querySelector('button[name="format"]')), close() {},
			}, formatId);
		},
		setTeam(form, team) {
			const index = window.Storage.teams.indexOf(team);
			$(form.querySelector('button[name="team"]')).val(index).html(TeamPopup.renderTeam(index));
			const room = app.rooms[""];
			room.curTeamIndex = index;
			room.curTeamFormat = form.querySelector('button[name="format"]').value;
		},
	};

	const clients = [newClient, oldClient];
	const currentClient = () => clients.find(client => client.detect());
	const searchFormClient = form => form && clients.find(client => client.detect() && client.form() === form);

	function readSelection() {
		try {
			const stored = localStorage.getItem(storageKey);
			if (!stored) {
				const format = localStorage.getItem("default_showdown_format");
				return format ? {format, team: null} : null;
			}
			const selection = JSON.parse(stored);
			const team = selection?.team;
			if (typeof selection?.format !== "string" || !selection.format ||
				(team !== null && (!team || typeof team.name !== "string" || typeof team.format !== "string" ||
					typeof team.folder !== "string" ||
					(team.teamid !== undefined && typeof team.teamid !== "number")))) {
				throw new TypeError("Invalid saved selection");
			}
			return selection;
		} catch (error) {
			report("Could not read the saved format and team.", error);
			return null;
		}
	}

	function save(client, form) {
		const formatButton = form.querySelector('button[name="format"]');
		const teamButton = form.querySelector('button[name="team"]');
		if (!formatButton || formatButton.disabled || !formatButton.value || !teamButton) return;
		const random = teamButton.value === "random";
		const team = random ? null : client.teamFromValue(teamButton.value);
		if (!random && (!team || client.isBox(team))) return;
		const savedTeam = random ? null : {
			name: team.name,
			format: team.format,
			folder: team.folder,
			...(team.teamid ? {teamid: team.teamid} : {}),
		};
		stopRestoring();
		try {
			localStorage.setItem(storageKey, JSON.stringify({format: toFormatId(formatButton.value), team: savedTeam}));
		} catch (error) {
			report("Could not save the selected format and team.", error);
		}
	}

	const selection = readSelection();
	let restoring = !!selection;
	let formatRestored = false;
	let timer;
	let poll;
	let observer;

	function stopRestoring() {
		restoring = false;
		observer?.disconnect();
		clearTimeout(timer);
		clearInterval(poll);
	}

	function scheduleRestore() {
		clearTimeout(timer);
		timer = setTimeout(restore, 0);
	}

	function apply(callback) {
		applying = true;
		try {
			callback();
		} finally {
			applying = false;
		}
	}

	function restore() {
		if (!restoring) return;
		const client = currentClient();
		const form = client?.form();
		const formatButton = form?.querySelector('button[name="format"]');
		if (!formatButton || formatButton.disabled || !formatButton.value || !client.connected(form)) return;
		// BattleFormats stays empty until the server sends its format list.
		const formats = window.BattleFormats;
		if (!formats || !Object.keys(formats).length) return;
		const formatId = toFormatId(selection.format);
		const format = formats[formatId];
		if (!format || !format.searchShow) {
			report(`Saved format "${selection.format}" is no longer available for matchmaking.`);
			stopRestoring();
			return;
		}
		if (!formatRestored) {
			formatRestored = true;
			apply(() => client.setFormat(form, formatId));
			// The team selection is re-rendered after a format change.
			scheduleRestore();
			return;
		}
		const teamButton = form.querySelector('button[name="team"]');
		if (!teamButton) return;
		if (!selection.team || teamButton.value === "random") {
			stopRestoring();
			return;
		}
		if (teamButton.disabled) return;
		const saved = selection.team;
		// Keys and indexes can change after a reload, so only restore an unambiguous identity.
		const candidates = client.teams().filter(team => !client.isBox(team) && (
			saved.teamid ? team.teamid === saved.teamid :
				team.name === saved.name && team.format === saved.format && team.folder === saved.folder
		));
		if (candidates.length !== 1) return;
		apply(() => client.setTeam(form, candidates[0]));
		stopRestoring();
	}

	document.addEventListener("submit", event => {
		const client = searchFormClient(event.target);
		if (client === newClient) save(client, event.target);
	}, true);

	// The old client searches from a button click handler instead of a form submit.
	document.addEventListener("click", event => {
		const button = event.target.closest?.('button[name="search"]');
		const form = button?.closest("form");
		const client = searchFormClient(form);
		if (client === oldClient && !button.classList.contains("disabled")) save(client, form);
	}, true);

	function handleInteraction(event) {
		if (!restoring || applying) return;
		const button = event.target.closest?.('button[name="format"], button[name="team"]');
		if (button && searchFormClient(button.closest("form"))) stopRestoring();
	}

	if (restoring) {
		// Capture also sees the non-bubbling change events emitted by Showdown.
		for (const type of ["pointerdown", "keydown", "change"]) {
			document.addEventListener(type, handleInteraction, true);
		}
		observer = new MutationObserver(scheduleRestore);
		observer.observe(document.documentElement, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["value", "disabled", "data-format", "class"],
		});
		// Loading formats or teams doesn't always change the DOM, so also poll.
		poll = setInterval(restore, 500);
		restore();
	}
})();
