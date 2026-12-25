/*
	The SchoolNexus demo's server, played by the browser.

	SchoolNexus was a Node.js app that drew its pages on the server. main.js asks that server for
	everything with $.get("/", …) and $.post("/", …), so this file answers those two calls from
	the records in demo-data.js. Nothing leaves the browser. Changes last until the tab is closed.

	The real server answered most changes with a whole new page, which main.js writes over the
	current one. Here a handler makes the change, redraws what it touched, and returns done(…),
	so main.js never gets an answer to write.
*/
(function () {
	"use strict";

	var STORE = "school-nexus-demo";
	var BACKUP = "school-nexus-demo-backup";
	var CLASSES = ["", "Kindergarten", "Nursery", "Prep", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "First Year", "Second Year"];
	var MONTHS = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
	var FEES = ["tuition", "admission", "security", "computer_lab", "science_lab", "sports", "library", "exam", "additional", "fine", "late"];
	var LEFT = 99;
	var USER = "Saad";

	// The records stop here, so this is always "today". main.js asks for it too.
	var TODAY = new Date(2018, 1, 14, 21, 18, 21);
	window.schoolToday = function () {
		return new Date(TODAY.getTime());
	};

	/* ---------------- Small helpers ---------------- */

	function esc(value) {
		return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
			return "&#" + c.charCodeAt(0) + ";";
		});
	}
	function num(value) {
		var n = parseFloat(value);
		return isNaN(n) ? 0 : n;
	}
	function int(value) {
		return Math.round(num(value));
	}
	function idOrNull(value) {
		return value == null || value === "" || value === "null" || value === "0" ? null : parseInt(value, 10);
	}
	function className(id) {
		return id == LEFT ? "Left" : CLASSES[id] || "None";
	}
	function sectionName(id) {
		return "ABCDE".charAt(id - 1) || "None";
	}
	function dateText(date) {
		return date.getDate() + "/" + (date.getMonth() + 1) + "/" + date.getFullYear();
	}
	function readDate(text) {
		var m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/.exec(text || "");
		if (!m) return null;
		var date = new Date(+m[3], m[2] - 1, +m[1]);
		return date.getMonth() === m[2] - 1 ? date : null;
	}
	function addDays(date, days) {
		return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
	}
	function startOfToday() {
		return new Date(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate());
	}
	function daysIn(year, month) {
		return new Date(year, month, 0).getDate();
	}
	function ordinal(n) {
		return n + (["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th");
	}
	function byId(list, id) {
		return list.filter(function (row) { return row.id == id; })[0];
	}
	function nextId(list) {
		return list.reduce(function (max, row) { return Math.max(max, row.id); }, 0) + 1;
	}
	function without(list, id) {
		return list.filter(function (row) { return row.id != id; });
	}
	function options(list, selected) {
		return list.map(function (o) {
			return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(selected) ? " selected" : "") + ">" + esc(o[1]) + "</option>";
		}).join("");
	}
	function cells(values, tag) {
		tag = tag || "td";
		return values.map(function (v) { return "<" + tag + ">" + esc(v) + "</" + tag + ">"; }).join("");
	}
	function link(name, id, css) {
		var text = name.replace(/^.*(?=[A-Z])/, "");
		return '<a id="' + name + "Link[" + esc(id) + ']" class="' + css + '" role="button" tabindex="0">' + text + "</a>";
	}
	function links(prefix, id, css, names) {
		return "<td>" + (names || ["Details", "Edit", "Delete"]).map(function (name) {
			return link(prefix + name, id, css);
		}).join(" | ") + "</td>";
	}
	function corner(across, down, extra) {
		return '<th><span class="time-table-first-column"><span>' + across + "&#8594;</span><span>" + down + "&#8595;</span></span>" + (extra || "") + "</th>";
	}

	// The same made-up numbers on every visit.
	function seeded(seed) {
		return function () {
			seed = (seed * 16807) % 2147483647;
			return seed / 2147483647;
		};
	}

	/* ---------------- The records ---------------- */

	var db;

	function seed() {
		var data = window.demoData;
		var random = seeded(1234);
		var person = function (p) {
			return { id: p[0], name: p[1], nic: p[2], qualification: p[3], field: p[4], income: p[5], email: p[6], phone: p[7], mobile: p[8], relation: p[9] || "" };
		};
		db = {
			fathers: data.fathers.map(person),
			mothers: data.mothers.map(person),
			guardians: data.guardians.map(person),
			students: data.students.map(function (s) {
				return {
					id: s[0], reg: s[1], name: s[2], father: s[3], mother: s[3], guardian: s[3], class: s[4], section: s[5],
					gender: s[6] === "M" ? "Male" : "Female", born: s[7], phone: s[8], email: s[9], address: s[10], concession: s[11],
					admitted: s[12], admittedClass: s[13], left: "", leftClass: null, picture: s[0] === 1 ? "Images/student-1.png" : ""
				};
			}),
			staff: data.staff.map(function (t) {
				return { id: t[0], name: t[1], role: t[2], salary: t[3], gender: t[4], qualification: t[5] || "", field: t[6] || "", subjects: t[7] || [], phone: "+44 1632 9600" + (10 + t[0]), email: t[1].toLowerCase().replace(/[^a-z]+/g, ".") + "@hogwarts.example" };
			}),
			subjects: data.subjects.slice(),
			classSubjects: {},
			classPeriods: {},
			teacherPeriods: {},
			incharge: { "11_0": 5, "13_0": 11 },
			timeTable: [],
			generalFees: {},
			fees: [],
			payroll: [],
			attendance: { students: [], staff: [], periods: [], times: [] },
			results: data.results,
			finals: {},
			dateSheets: {},
			scheme: { termwise: {}, weekly: {} },
			events: [
				{ Month: 2, Day: 2, Event: "Quidditch trials" }, { Month: 2, Day: 14, Event: "Valentine's Day" },
				{ Month: 3, Day: 1, Event: "New session starts" }, { Month: 10, Day: 31, Event: "Halloween feast" }
			],
			reminders: [
				{ id: 3, by: USER, message: "All classes end at noon on Saturday for the Quidditch final.", from: "2/2/2018", to: "5/3/2018", target: "All" },
				{ id: 2, by: USER, message: "The Forbidden Forest is out of bounds to all students.", from: "30/12/2017", to: "5/12/2019", target: "All" }
			],
			users: [{ name: "Accounts", role: "Accounts" }, { name: USER, role: "Administrator" }, { name: "Teacher", role: "Teacher", teacher: 5 }],
			logs: data.logs.slice(),
			holidays: { sunday: true, friday: false, saturday: true },
			leaves: [],
			periods: $.extend({}, data.periods, { "break": true }),
			session: { year: 2017, start: 3, pass: 33, terms: data.terms },
			feeRules: { late_fee_date: 10, late_fee_daily_fine: 10, siblings: [25, 50, 75, 100] },
			school: { name: "Hogwarts School of Witchcraft", address: "Hogwarts Castle, Scottish Highlands", phone: "+44 1632 960713", email: "owlery@hogwarts.example" },
			software: { time_attendance: false, interactive_messaging: false },
			logos: {}
		};

		$.each(data.classSubjects, function (c, list) {
			db.classSubjects[c + "_0"] = list;
			db.classPeriods[c] = {};
			list.forEach(function (subject, i) { db.classPeriods[c][subject] = data.classPeriods[c][i]; });
			for (var month = 1; month <= 12; month++) {
				db.generalFees[c + "_" + month] = { tuition: c < 4 ? 2500 : c < 9 ? 3000 : c < 12 ? 4000 : 5000 };
			}
		});
		$.each(data.teacherPeriods, function (t, list) {
			db.teacherPeriods[t] = {};
			byId(db.staff, t).subjects.forEach(function (subject, i) { db.teacherPeriods[t][subject] = list[i]; });
		});
		$.each(data.timeTable, function (key, slots) {
			var at = key.split("_");
			db.timeTable.push({ class: +at[0], section: null, day: +at[1], slots: slots });
		});

		// January was billed and paid. February is only billed for class Eight, which the home page points out.
		makeFees(11, 2018, 1);
		db.fees.forEach(function (fee) { fee.paid = feeTotal(fee); fee.late = 0; fee.paid = feeTotal(fee); });
		makeFees(11, 2018, 2);
		db.fees.forEach(function (fee, i) { if (fee.month === 2 && i % 3 === 0) { fee.late = 0; fee.paid = feeTotal(fee); } });
		makePayroll(2018, 1);
		db.payroll.forEach(function (pay) { pay.paid = payTotal(pay); });
		makePayroll(2018, 2);

		[1, 2].forEach(function (month) {
			makeAttendance("students", active(), 2018, month, 0, random);
			makeAttendance("staff", db.staff, 2018, month, 0, random);
		});
		makeAttendance("times", active().filter(function (s) { return s.class === 11; }), 2018, 2, 0, random);
		[1, 14].forEach(function (day) {
			makeAttendance("periods", active().filter(function (s) { return s.class === 11; }), 2018, 2, day, random);
		});
		// Someone has to be away today, or Absence Management has nothing to manage.
		db.attendance.staff.forEach(function (row) {
			if (row.month === 2) row.days[13] = row.who === 12 ? "A" : "P";
		});

		makeFinal(2017, 13);
		makeDateSheet(1, "18/4/2017");
		makeDateSheet(6, "19/2/2018");
		$.each(data.classSubjects, function (c, list) {
			list.forEach(function (subject) {
				data.topics[subject].forEach(function (topic, i) { db.scheme.termwise[c + "_" + subject + "_" + (i + 1)] = topic; });
			});
		});
	}

	function save() {
		try {
			sessionStorage.setItem(STORE, JSON.stringify(db));
		} catch (e) {
			// Storage is full or switched off. The demo still works, it just forgets on reload.
		}
	}
	function load() {
		try {
			db = JSON.parse(sessionStorage.getItem(STORE));
		} catch (e) {
			db = null;
		}
		if (!db || !db.students) {
			seed();
		}
	}
	function log(action, target) {
		db.logs.unshift([db.logs.length ? db.logs[0][0] + 1 : 1, USER, dateText(TODAY), new Date().toTimeString().slice(0, 8), action, target]);
	}

	/* ---------------- Who and what matches a form ---------------- */

	function active() {
		return db.students.filter(function (s) { return s.class !== LEFT; });
	}
	function father(s) {
		return byId(db.fathers, s.father) || {};
	}
	// Every "Selection Method" and "Search By" menu, for students.
	function pickStudents(q, from) {
		var method = q.method && !/^(List|Details|AD)$/.test(q.method) ? q.method : q.selectionMethod || q.searchMethod || "";
		var text = function (value, part) { return String(value || "").toLowerCase().indexOf(String(part || "").trim().toLowerCase()) !== -1; };
		return (from || db.students).filter(function (s) {
			switch (method) {
				case "class": return s.class == q["class"];
				case "section": return s.section == q.section;
				case "classAndSection": return s.class == q["class"] && s.section == q.section;
				case "gender": return s.gender === q.gender;
				case "family": return s.father == q.father;
				case "registration": return text(s.reg, q.registration);
				case "father": return text(father(s).name, q.father);
				case "student": return text(s.name, q.student);
			}
			return s.class !== LEFT;
		});
	}
	function pickStaff(q) {
		var method = q.method || q.selectionMethod || "";
		var name = String(q.name || q.staff || "").trim().toLowerCase();
		return db.staff.filter(function (t) {
			if (method === "role") {
				return t.role === q.role && (q.role !== "teacher" || !idOrNull(q.subject) || t.subjects.indexOf(+q.subject) !== -1);
			}
			if (method === "gender") return t.gender.toLowerCase() === String(q.gender).toLowerCase();
			if (method === "subject") return t.subjects.indexOf(+q.subject) !== -1;
			return t.name.toLowerCase().indexOf(name) !== -1;
		});
	}
	function teachers() {
		return db.staff.filter(function (t) { return t.role === "teacher"; });
	}
	function subjectName(id) {
		return db.subjects[id - 1] || "";
	}
	function subjectsOf(classId, sectionId) {
		return db.classSubjects[classId + "_" + (sectionId || 0)] || db.classSubjects[classId + "_0"] || [];
	}
	// Class rows, or class and section rows, that have students in them.
	function classRows(bySection) {
		var rows = [];
		for (var c = 1; c <= 15; c++) {
			var inClass = active().filter(function (s) { return s.class === c; });
			if (!inClass.length) continue;
			if (!bySection) {
				rows.push({ class: c, section: null, name: className(c), id: "class_" + c });
				continue;
			}
			for (var n = 1; n <= 5; n++) {
				if (inClass.some(function (s) { return s.section === n; })) {
					rows.push({ class: c, section: n, name: className(c) + " " + sectionName(n), id: "class_" + c + "_Section_" + n });
				}
			}
		}
		return rows;
	}
	function isLeave(date) {
		var day = date.getDay();
		if ((day === 0 && db.holidays.sunday) || (day === 5 && db.holidays.friday) || (day === 6 && db.holidays.saturday)) return true;
		return db.leaves.some(function (l) {
			return readDate(l.from) <= date && readDate(l.to || l.from) >= date;
		});
	}

	/* ---------------- Fees and payroll ---------------- */

	function feeTotal(fee) {
		var sum = FEES.reduce(function (total, key) { return total + num(fee[key]); }, 0);
		return Math.round(sum * Math.max(0, 100 - num(fee.concession) - num(fee.sibling)) / 100) + num(fee.balance);
	}
	// The eldest pays in full, and each younger brother or sister a little less.
	function siblingConcession(student) {
		var family = active().filter(function (s) { return s.father === student.father; }).sort(function (a, b) {
			return b.class - a.class || a.id - b.id;
		});
		var place = family.indexOf(student);
		return place > 0 ? num(db.feeRules.siblings[Math.min(place, 4) - 1]) : 0;
	}
	function lateDays(year, month) {
		var due = new Date(year, month - 1, num(db.feeRules.late_fee_date));
		var end = new Date(year, month, 0);
		return Math.max(0, Math.round((Math.min(startOfToday(), end) - due) / 864e5));
	}
	function owed(list, key, who, year, month, total) {
		return list.reduce(function (sum, row) {
			return row[key] === who && row.year === (month === 1 ? year - 1 : year) && row.month === (month === 1 ? 12 : month - 1) ? sum + total(row) - num(row.paid) : sum;
		}, 0);
	}
	function newFee(student, year, month) {
		return {
			id: nextId(db.fees), student: student.id, year: year, month: month, class: student.class, section: student.section,
			balance: owed(db.fees, "student", student.id, year, month, feeTotal), concession: num(student.concession), sibling: siblingConcession(student), paid: 0
		};
	}
	function makeFees(classId, year, month) {
		var students = active().filter(function (s) { return classId == LEFT || s.class == classId; });
		students.forEach(function (student) {
			db.fees = db.fees.filter(function (f) { return !(f.student === student.id && f.year === year && f.month === month); });
			var fee = $.extend(newFee(student, year, month), db.generalFees[student.class + "_" + month]);
			fee.late = lateDays(year, month) * num(db.feeRules.late_fee_daily_fine);
			db.fees.push(fee);
		});
		return students.length;
	}
	function payTotal(pay) {
		return num(pay.salary) + num(pay.bonus) + num(pay.overtime) + num(pay.balance);
	}
	function makePayroll(year, month) {
		db.payroll = db.payroll.filter(function (p) { return p.year !== year || p.month !== month; });
		db.staff.forEach(function (t) {
			db.payroll.push({ id: nextId(db.payroll), staff: t.id, year: year, month: month, balance: owed(db.payroll, "staff", t.id, year, month, payTotal), salary: t.salary, bonus: 0, overtime: 0, paid: 0 });
		});
	}

	/* ---------------- Attendance ---------------- */

	// One row per person and month: a letter a day (or a period), P, A or L. Times keep [entry, exit].
	function makeAttendance(kind, people, year, month, day, random) {
		people.forEach(function (person) {
			var length = kind === "periods" ? 8 : daysIn(year, month);
			var row = { id: nextId(db.attendance[kind]), who: person.id, class: person.class, section: person.section, year: year, month: month, day: day || 0, days: [] };
			for (var i = 1; i <= length; i++) {
				var date = new Date(year, month - 1, kind === "periods" ? day : i);
				var off = isLeave(date) || date > startOfToday();
				if (kind === "periods" && i > num(db.periods["periods_day_" + date.getDay()])) off = true;
				if (kind === "times") {
					var there = random && !off && random() > 0.05;
					row.days.push(there ? ["07:" + (40 + Math.floor(random() * 19)), "12:" + (30 + Math.floor(random() * 15))] : ["", ""]);
				} else {
					row.days.push(off ? "L" : random && random() < 0.06 ? "A" : "P");
				}
			}
			db.attendance[kind] = db.attendance[kind].filter(function (r) {
				return !(r.who === row.who && r.year === year && r.month === month && r.day === row.day);
			});
			db.attendance[kind].push(row);
		});
	}
	function attendanceRows(kind, q) {
		var people = kind === "staff" ? pickStaff(q) : pickStudents(q);
		var ids = people.map(function (p) { return p.id; });
		return db.attendance[kind].filter(function (row) {
			return row.year == q.year && row.month == q.month && (kind !== "periods" || row.day == q.day) && ids.indexOf(row.who) !== -1;
		}).sort(function (a, b) { return a.who - b.who; });
	}
	function percent(days) {
		var here = days.filter(function (d) { return d === "P"; }).length;
		var away = days.filter(function (d) { return d === "A"; }).length;
		return here + away ? (here / (here + away) * 100).toFixed(2) : "";
	}
	var MARKS = { L: ["leave", "null"], P: ["present", "true"], A: ["absent", "false"] };

	function whoCells(kind, row) {
		if (kind === "staff") {
			var t = byId(db.staff, row.who);
			return cells([t.name, t.role, t.gender]);
		}
		var s = byId(db.students, row.who);
		return cells([s.reg, s.name, className(row.class), sectionName(row.section), s.gender]);
	}
	function attendanceTable(kind, q, printing) {
		var rows = attendanceRows(kind, q);
		if (!rows.length) return "";
		var prefix = kind === "periods" ? "period_" : "day_";
		var length = kind === "periods" ? 8 : daysIn(q.year, q.month);
		var lead = kind === "staff" ? ["ID", "Name", "Role", "Gender"] : ["ID", "Reg. No.", "Name", "Class", "Section", "Gender"];
		var css = { students: "attendance-student-list-link", staff: "attendance-staff-list-link", periods: "attendance-period-list-link", times: "attendance-time-list-link" }[kind];
		var linkName = { students: "attendanceStudents", staff: "attendanceStaff", periods: "attendancePeriods", times: "attendanceTimes" }[kind];
		var i, all = "", days = [];
		for (i = 1; i <= length; i++) {
			days.push(i);
			all += '<th><select name="' + i + '" aria-label="Set everyone for ' + i + '">' + options([["null", "Leave"], ["true", "Present"], ["false", "Absent"]]) + "</select></th>";
		}
		var closed = days.map(function (day) {
			var date = new Date(q.year, q.month - 1, kind === "periods" ? q.day : day);
			return isLeave(date) || (kind === "periods" && day > num(db.periods["periods_day_" + date.getDay()]));
		});
		var header = "<tr>" + cells(lead.concat(days, kind === "times" ? [] : ["%"], printing ? [] : ["Actions"]), "th") + "</tr>";
		if (!printing && kind !== "times") {
			header = '<tr><th colspan="' + lead.length + '"></th>' + all + "<th></th><th></th></tr>" + header;
		}
		var body = rows.map(function (row, r) {
			var html = "<tr><td>" + row.id + (printing ? "" : '<input type="hidden" name="id[' + r + ']" value="' + row.id + '">') + "</td>" + whoCells(kind, row);
			for (var d = 0; d < length; d++) {
				var name = prefix + (d + 1), value = row.days[d];
				if (kind === "times") {
					html += timesCell(name, r, value, closed[d], printing);
				} else if (printing) {
					html += '<td class="' + MARKS[value][0] + '">' + value + "</td>";
				} else if (closed[d]) {
					html += '<td class="leave"><select name="' + name + "[" + r + ']" disabled><option value="null">Leave</option></select><input type="hidden" name="' + name + "[" + r + ']" value="null"></td>';
				} else {
					html += '<td class="' + MARKS[value][0] + '"><select name="' + name + "[" + r + ']" aria-label="' + (d + 1) + '">' + options([["null", "Leave"], ["true", "Present"], ["false", "Absent"]], MARKS[value][1]) + "</select></td>";
				}
			}
			if (kind !== "times") html += "<td>" + percent(row.days) + "</td>";
			return html + (printing ? "" : "<td>" + link(linkName + "Delete", row.id, css) + "</td>") + "</tr>";
		}).join("");
		return { tableHeader: header, tableBody: body };
	}
	function timesCell(name, r, value, closed, printing) {
		if (printing) return '<td class="' + (closed ? "leave" : "") + '">' + (value[0] ? value[0] + "<br>" + value[1] : "") + "</td>";
		var input = function (which, text, at) {
			var full = name + "_" + which + "[" + r + "]";
			return '<label for="' + full + '">' + text + ' </label><input type="time" name="' + full + '" id="' + full + '" value="' + esc(value[at]) + '"' + (closed ? " disabled" : "") + ">";
		};
		return "<td" + (closed ? ' class="leave"' : "") + ">" + input("entry", "Entry", 0) + "<br>" + input("exit", "Exit", 1) + "</td>";
	}
	function updateAttendance(kind, q) {
		var prefix = kind === "periods" ? "period_" : "day_";
		var letter = { "null": "L", "true": "P", "false": "A" };
		for (var r = 0; ("id[" + r + "]") in q; r++) {
			var row = byId(db.attendance[kind], q["id[" + r + "]"]);
			if (!row) continue;
			for (var d = 0; d < row.days.length; d++) {
				var name = prefix + (d + 1);
				if (kind === "times") {
					if ((name + "_entry[" + r + "]") in q) row.days[d] = [q[name + "_entry[" + r + "]"], q[name + "_exit[" + r + "]"]];
				} else if ((name + "[" + r + "]") in q) {
					row.days[d] = letter[q[name + "[" + r + "]"]] || "L";
				}
			}
		}
	}

	/* ---------------- Results ---------------- */

	function sessionYear() {
		return num(db.session.year);
	}
	function resultStudents(q) {
		return active().filter(function (s) {
			return s.class == q["class"] && (q.by !== "sections" || s.section == q.section);
		});
	}
	function termResult(year, term, classId) {
		return db.results[year + "_" + term + "_" + classId];
	}
	function sum(list) {
		return list.reduce(function (total, n) { return total + num(n); }, 0);
	}
	// Totals, percentages and the first three places, for a list of [student id, marks].
	function ranked(rows, max) {
		var out = rows.map(function (row) {
			var total = Math.round(sum(row[1]));
			return { id: row[0], marks: row[1], total: total, percent: max ? (total / max * 100).toFixed(2) : "0.00", place: "" };
		});
		out.slice().sort(function (a, b) { return b.total - a.total; }).slice(0, 3).forEach(function (row, i) {
			if (row.total) row.place = ordinal(i + 1);
		});
		return out;
	}
	function termSheet(q) {
		var result = termResult(q.year, q.term, q["class"]);
		if (!result) return null;
		var names = subjectsOf(q["class"], q.by === "sections" ? q.section : 0).map(subjectName);
		if (result.extra) names.push(result.extra);
		var students = db.students.filter(function (s) {
			return result.marks[s.id] && (q.by !== "sections" || s.section == q.section);
		});
		if (!students.length) return null;
		var max = names.map(function (n, i) { return num(result.max[i]); });
		return {
			names: names, max: max, students: students,
			rows: ranked(students.map(function (s) {
				return [s.id, names.map(function (n, i) { return num(result.marks[s.id][i]); })];
			}), sum(max))
		};
	}
	function makeFinal(year, classId) {
		var terms = db.session.terms, marks = {}, max = [], weighted = [];
		for (var t = 1; t <= terms.length; t++) {
			var result = termResult(year, t, classId);
			if (!result) return false;
			max.push(sum(result.max));
			weighted.push(Math.round(max[t - 1] * num(terms[t - 1][2]) / 100));
			$.each(result.marks, function (id, list) {
				(marks[id] = marks[id] || [])[t - 1] = Math.round(sum(list) * num(terms[t - 1][2]) / 100);
			});
		}
		db.finals[year + "_" + classId] = { max: max, weighted: weighted, marks: marks };
		return true;
	}
	function finalSheet(q) {
		var final = db.finals[q.year + "_" + q["class"]];
		if (!final) return null;
		var students = db.students.filter(function (s) {
			return final.marks[s.id] && (q.by !== "sections" || s.section == q.section);
		});
		if (!students.length) return null;
		return {
			max: final.max, weighted: final.weighted, students: students,
			rows: ranked(students.map(function (s) {
				return [s.id, final.max.map(function (m, i) { return num(final.marks[s.id][i]); })];
			}), sum(final.weighted))
		};
	}
	function resultBody(sheet, max) {
		return sheet.rows.map(function (row, i) {
			return "<tr><td>" + esc(sheet.students[i].name) + "</td>" + row.marks.map(function (mark, m) {
				var fail = max[m] && mark / max[m] * 100 < num(db.session.pass);
				return "<td" + (fail ? ' class="fail"' : "") + ">" + mark + "</td>";
			}).join("") + "<td>" + row.total + "</td><td>" + row.percent + '</td><td class="position">' + row.place + "</td></tr>";
		}).join("");
	}
	function termTable(q) {
		var sheet = termSheet(q);
		if (!sheet) return "";
		return {
			tableHeader: "<tr>" + corner("Subjects", "Students") + cells(sheet.names.concat(["Total", "Percentage", "Remarks"]), "th") + "</tr><tr>" +
				cells(["Maximum Marks"].concat(sheet.max, [sum(sheet.max), "", ""]), "th") + "</tr>",
			tableBody: resultBody(sheet, sheet.max)
		};
	}
	function finalTable(q) {
		var sheet = finalSheet(q);
		if (!sheet) return "";
		return {
			tableHeader: "<tr>" + corner("Terms", "Students") + cells(sheet.max.map(function (m, i) { return "Term " + (i + 1); }).concat(["Total", "Percentage", "Remarks"]), "th") + "</tr><tr>" +
				cells(["Maximum Marks"].concat(sheet.max, [sum(sheet.max), "", ""]), "th") + "</tr><tr>" +
				cells(["Weighted Maximum"].concat(sheet.weighted, [sum(sheet.weighted), "", ""]), "th") + "</tr>",
			tableBody: resultBody(sheet, sheet.weighted)
		};
	}
	function resultsEditTable(q) {
		var students = resultStudents(q);
		if (!students.length) return "";
		var names = subjectsOf(q["class"], q.by === "sections" ? q.section : 0).map(subjectName);
		var result = termResult(sessionYear(), q.term, q["class"]) || { max: [], marks: {} };
		var count = names.length;
		var hide = result.extra ? "" : ' style="display: none"', off = result.extra ? "" : " disabled";
		var hidden = function (name, value) { return '<input type="hidden" name="' + name + '" value="' + esc(value) + '">'; };
		var field = function (name, value, max, extra) {
			return '<input type="number" min="0" max="' + max + '" name="' + name + '" id="' + name + '" value="' + esc(value) + '" required' + (extra || "") + ">";
		};
		var top = corner("Subjects", "Students", hidden("class", q["class"]) + hidden("section", q.by === "sections" ? q.section : "null") + hidden("term", q.term) + hidden("by", q.by));
		var second = "<th><small>Maximum Marks</small></th>", max = [];
		for (var i = 1; i <= count + 1; i++) {
			var extra = i > count, value = extra ? result.extra || "" : names[i - 1], n = extra ? 9 : i;
			max[i] = num(result.max[i - 1]) || (extra ? 50 : 100);
			top += extra
				? '<th class="extra-subject"' + hide + '><input type="text" id="name_Subject_9" aria-label="Extra subject" value="' + esc(value) + '" required' + off + '><input type="hidden" name="subject_Subject_9" id="subject_Subject_9" value="' + esc(value) + '"' + off + "></th>"
				: "<th>" + esc(value) + '<input type="hidden" name="subject_Subject_' + i + '" id="subject_Subject_' + i + '" value="' + esc(value) + '"></th>';
			second += (extra ? '<th class="extra-subject"' + hide + ">" : "<th>") + field("total_Subject_" + n, max[i], 100, extra ? off : "") + "</th>";
		}
		return {
			tableHeader: '<tr class="first-row">' + top + '<th>Total</th></tr><tr class="second-row">' + second + '<th id="total_All">' + sum(max.slice(1, result.extra ? undefined : -1)) + "</th></tr>",
			tableBody: students.map(function (s) {
				var marks = result.marks[s.id] || [], html = "<tr><td>" + esc(s.name) + "</td>";
				for (var i = 1; i <= count + 1; i++) {
					var extra = i > count;
					html += (extra ? '<td class="extra-subject"' + hide + ">" : "<td>") + field("marks_Student_" + s.id + "_Subject_" + (extra ? 9 : i), marks[i - 1] == null ? "" : marks[i - 1], max[i], extra ? off : "") + "</td>";
				}
				return html + '<td id="total_Student_' + s.id + '">' + sum(marks) + "</td></tr>";
			}).join("")
		};
	}

	/* ---------------- Date sheets and the study scheme ---------------- */

	function termDates(term) {
		var t = db.session.terms[term - 1];
		return t && { start: readDate(t[0]), end: readDate(t[1]) };
	}
	function workingDays(from, end, count) {
		var days = [];
		for (var date = from; date <= end && days.length < count; date = addDays(date, 1)) {
			if (!isLeave(date)) days.push(date);
		}
		return days;
	}
	function sheetKey(term, by) {
		return term + "_" + (/section/i.test(by) ? "sections" : "classes");
	}
	function makeDateSheet(term, start) {
		var days = workingDays(readDate(start), termDates(term).end, 8);
		var sheet = { days: days.map(dateText), exams: {} };
		classRows(false).forEach(function (row, r) {
			subjectsOf(row.class).forEach(function (subject, i) {
				sheet.exams[row.id + "_" + ((i + r) % days.length + 1)] = subjectName(subject);
			});
		});
		db.dateSheets[sheetKey(term, "classes")] = sheet;
	}
	function examDay(date, n) {
		return "<th>" + dateText(date) + ' <input type="hidden" id="day_' + n + '_Date" name="day_' + n + '_Date" value="' + date.getFullYear() + "-" + ("0" + (date.getMonth() + 1)).slice(-2) + "-" + ("0" + date.getDate()).slice(-2) + 'T00:00:00"></th>';
	}
	function examCell(row, n, chosen) {
		var id = row.id + "_Day_" + n + "_Exam";
		return '<td><select id="' + id + '" name="' + id + '" aria-label="' + esc(row.name) + ", day " + n + '">' + options([["None", "- Select -"]].concat(subjectsOf(row.class, row.section).map(function (s) {
			return [subjectName(s), subjectName(s)];
		})), chosen || "None") + "</select></td>";
	}
	function dateSheetEditor(term, from, by) {
		var dates = termDates(term);
		if (!from || !dates || from < dates.start || from > dates.end) return null;
		var days = workingDays(from, dates.end, 8);
		if (days.length < 8) return null;
		var saved = db.dateSheets[sheetKey(term, by)];
		if (saved && saved.days[0] === dateText(days[0])) {
			days = saved.days.map(readDate);
		} else {
			saved = null;
		}
		return {
			tableHeader: "<tr>" + corner("Days", "Classes") + days.map(function (d, i) { return examDay(d, i + 1); }).join("") + "</tr>",
			tableBody: classRows(/section/i.test(by)).map(function (row) {
				return "<tr><td>" + esc(row.name) + "</td>" + days.map(function (d, i) {
					return examCell(row, i + 1, saved && saved.exams[row.id + "_" + (i + 1)]);
				}).join("") + "</tr>";
			}).join("")
		};
	}
	function dateSheetTable(term, by) {
		var sheet = db.dateSheets[sheetKey(term, by)];
		if (!sheet) return null;
		return {
			tableHeader: "<tr>" + corner("Days", "Classes") + cells(sheet.days, "th") + "</tr>",
			tableBody: classRows(/section/i.test(by)).map(function (row) {
				return "<tr><td>" + esc(row.name) + "</td>" + sheet.days.map(function (d, i) {
					var exam = sheet.exams[row.id + "_" + (i + 1)];
					return exam ? "<td>" + esc(exam) + "</td>" : '<td class="disabled"></td>';
				}).join("") + "</tr>";
			}).join("")
		};
	}

	function weeks() {
		var start = new Date(sessionYear(), num(db.session.start) - 1, 1), list = [];
		for (var i = 0; i < 52; i++) list.push({ from: addDays(start, i * 7), to: addDays(start, i * 7 + 6) });
		return list;
	}
	// A week nobody has filled in follows the term's plan.
	function weekTopic(classId, subject, week, from) {
		var key = classId + "_" + subject + "_" + week;
		if (key in db.scheme.weekly) return db.scheme.weekly[key];
		for (var t = 1; t <= db.session.terms.length; t++) {
			var dates = termDates(t);
			if (dates.start && from >= addDays(dates.start, -6) && from <= dates.end) {
				return db.scheme.termwise[classId + "_" + subject + "_" + t] || "";
			}
		}
		return "";
	}
	function schemeTable(method, classId, editing) {
		var subjects = subjectsOf(classId), rows;
		if (method === "weekly") {
			rows = weeks().map(function (w, i) {
				return [i + 1, "Week " + (i + 1), dateText(w.from) + " - " + dateText(w.to), function (s) { return weekTopic(classId, s, i + 1, w.from); }];
			});
		} else {
			rows = db.session.terms.map(function (t, i) {
				return [i + 1, "Term " + (i + 1), t[0] + " - " + t[1], function (s) { return db.scheme.termwise[classId + "_" + s + "_" + (i + 1)] || ""; }];
			});
		}
		return "<thead><tr>" + corner("Subjects", method === "weekly" ? "Weeks" : "Terms", editing ? '<input type="hidden" name="class" value="' + classId + '">' : "") +
			cells(subjects.map(subjectName), "th") + "</tr></thead><tbody>" + rows.map(function (row) {
				return "<tr><td><span>" + row[1] + '</span><span class="small">' + row[2] + "</span></td>" + subjects.map(function (s) {
					var text = esc(row[3](s));
					return "<td>" + (editing ? '<input type="text" name="course_' + classId + "_" + s + "_" + row[0] + '" aria-label="' + esc(subjectName(s)) + ", " + row[1] + '" value="' + text + '">' : text) + "</td>";
				}).join("") + "</tr>";
			}).join("") + "</tbody>";
	}

	/* ---------------- Drawing the lists ---------------- */

	// What each list was last asked for, so that a change redraws the same rows.
	var asked = {
		student: {}, fee: { year: 2018, month: 2 }, payroll: { year: 2018, month: 2 }, staff: {}, users: {},
		attendanceStudents: { year: 2018, month: 2, method: "class", "class": 11 }, attendanceStaff: { year: 2018, month: 2 },
		attendancePeriods: { year: 2018, month: 2, day: 14 }, attendanceTimes: { year: 2018, month: 2 }
	};

	function studentRows(q) {
		return pickStudents(q).map(function (s) {
			return "<tr>" + cells([s.id, s.reg, s.name, father(s).name, className(s.class), sectionName(s.section), s.gender, s.phone]) + links("student", s.id, "student-list-link") + "</tr>";
		}).join("");
	}
	function awRows(q) {
		return pickStudents(q).map(function (s) {
			return "<tr>" + cells([s.id, s.reg, s.name, s.admitted, className(s.admittedClass), s.left, s.leftClass ? className(s.leftClass) : ""]) + "</tr>";
		}).join("");
	}
	function pickFees(q) {
		var ids = pickStudents(q, q.method || q.selectionMethod || q.searchMethod ? null : db.students).map(function (s) { return s.id; });
		return db.fees.filter(function (f) {
			return f.year == q.year && f.month == q.month && ids.indexOf(f.student) !== -1;
		});
	}
	function feeRows(q) {
		return pickFees(q).map(function (f) {
			var s = byId(db.students, f.student);
			return "<tr>" + cells([f.id, s.reg, s.name, className(f.class), sectionName(f.section), s.gender, feeTotal(f), f.balance, f.paid]) + links("fee", f.id, "fee-list-link") + "</tr>";
		}).join("");
	}
	function pickPayroll(q) {
		var ids = pickStaff(q).map(function (t) { return t.id; });
		return db.payroll.filter(function (p) {
			return p.year == q.year && p.month == q.month && ids.indexOf(p.staff) !== -1;
		});
	}
	function payrollCells(p) {
		var t = byId(db.staff, p.staff);
		return cells([p.id, t.name, t.role, t.gender, p.year, p.month, payTotal(p), p.balance, p.paid]);
	}
	function payrollRows(q) {
		return pickPayroll(q).map(function (p) {
			return "<tr>" + payrollCells(p) + links("payroll", p.id, "payroll-list-link") + "</tr>";
		}).join("");
	}
	function staffRows(q) {
		return pickStaff(q).map(function (t) {
			return "<tr>" + cells([t.id, t.name, t.role, t.salary, t.gender]) + links("staff", t.id, "staff-list-link") + "</tr>";
		}).join("");
	}
	function userRows(q) {
		return db.users.filter(function (u) {
			return u.name.toLowerCase().indexOf(String(q.username || "").trim().toLowerCase()) !== -1 && (!q.role || q.role === "Any" || u.role === q.role);
		}).map(function (u) {
			return "<tr>" + cells([u.name, u.role]) + links("users", u.name, "users-list-link", u.name === USER ? ["Edit"] : ["Edit", "Delete"]) + "</tr>";
		}).join("");
	}
	function logRows(q) {
		var from = readDate(q.date_from), to = readDate(q.date_to), any = function (value) { return !value || value === "Any"; };
		return db.logs.filter(function (l) {
			var date = readDate(l[2]);
			if (q.selection_method === "id" && l[0] != q.id) return false;
			if (q.selection_method === "username" && l[1].toLowerCase() !== String(q.username).trim().toLowerCase()) return false;
			if (q.selection_date === "date" && from && +date !== +from) return false;
			if (q.selection_date === "date_range" && ((from && date < from) || (to && date > to))) return false;
			return (any(q.action) || l[4] === q.action) && (any(q.target) || l[5].replace(/ /g, "_").indexOf(q.target) === 0);
		}).map(function (l) { return "<tr>" + cells(l) + "</tr>"; }).join("");
	}
	function empty(columns, text) {
		return '<tr><td colspan="' + columns + '">' + text + "</td></tr>";
	}

	var draw = {
		home: function () {
			var today = startOfToday(), terms = db.session.terms;
			var term = terms.map(function (t, i) { return i + 1; }).filter(function (n) {
				var d = termDates(n);
				return d.start <= today && d.end >= today;
			})[0];
			$("#sessionCurrentYear").text(sessionYear());
			$("#sessionStartDate").text(dateText(new Date(sessionYear(), db.session.start - 1, 1)));
			$("#sessionEndDate").text(dateText(new Date(sessionYear() + 1, db.session.start - 1, 0)));
			$("#termCurrent").text(term || "None");
			$("#termStartDate").text(term ? terms[term - 1][0] : "");
			$("#termEndDate").text(term ? terms[term - 1][1] : "");
			var billed = db.fees.filter(function (f) { return f.year === 2018 && f.month === 2; }).map(function (f) { return f.student; });
			var paid = db.payroll.filter(function (p) { return p.year === 2018 && p.month === 2; }).map(function (p) { return p.staff; });
			var warnings = [];
			if (active().some(function (s) { return billed.indexOf(s.id) === -1; })) warnings.push("Fees");
			if (db.staff.some(function (t) { return paid.indexOf(t.id) === -1; })) warnings.push("Payroll");
			$("#homeContainerWarnings").html(warnings.map(function (name) {
				return '<div class="home-small-container home-warning"><div class="home-small-container-inner"><h2>' + name + "</h2> For the Month Are Not All Generated.</div></div>";
			}).join(""));
			$("#homeRemindersTable tbody").html(db.reminders.filter(function (r) {
				return readDate(r.from) <= today && readDate(r.to) >= today;
			}).map(function (r) {
				return "<tr>" + cells([r.by, r.message, r.from, r.to, r.target]) + "</tr>";
			}).join("") || empty(5, "No reminders for today."));
		},
		student: function () {
			$("#studentListTab tbody").html(studentRows(asked.student) || empty(9, "No students match."));
			if (!$("#studentAwTab tbody tr").length) $("#studentAwTab tbody").html(awRows({}));
			var id = nextId(db.students);
			$("#studentAddID, #studentAddIDHidden").val(id);
			var fathers = db.fathers.filter(function (f) {
				return db.students.some(function (s) { return s.father === f.id; });
			}).map(function (f) { return [f.id, f.name]; }).sort(function (a, b) { return a[1] < b[1] ? -1 : 1; });
			$("select[name=father]").each(function () { refill(this, fathers); });
		},
		fee: function () {
			var q = asked.fee;
			$("#feeListTab h1").text("Fee Records: " + MONTHS[+q.month] + ", " + q.year);
			$("#feeListTab tbody").html(feeRows(q) || empty(10, "No fee records match."));
		},
		payroll: function () {
			var q = asked.payroll;
			$("#payrollListTab h1").text("Payroll Records: " + MONTHS[+q.month] + ", " + q.year);
			$("#payrollListTab tbody").html(payrollRows(q) || empty(10, "No payroll records match."));
		},
		staff: function () {
			$("#staffListTab tbody").html(staffRows(asked.staff) || empty(6, "No staff match."));
			var list = teachers().map(function (t) { return [t.id, t.name]; });
			$("#usersAddTeacher, #usersEditTeacher, #timeTableViewSelectTeacher, #settingsCSDetailsEditIncharge").each(function () { refill(this, list); });
		},
		attendance: function () {
			[["students", "attendanceStudents", "Student Attendance: "], ["staff", "attendanceStaff", "Staff Attendance: "], ["periods", "attendancePeriods", "Periods Attendance: "], ["times", "attendanceTimes", "Entry Exit Times: "]].forEach(function (a) {
				var q = asked[a[1]], table = attendanceTable(a[0], q), tab = $("#" + a[1] + "Tab");
				tab.find("h1").text(a[2] + (q.day ? q.day + " " : "") + MONTHS[+q.month] + ", " + q.year);
				tab.find("thead").html(table ? table.tableHeader : "");
				tab.find("tbody").html(table ? table.tableBody : empty(1, "No attendance recorded yet. Pick a class and a month, then press Generate."));
			});
		},
		timeTable: function () {
			var row = function (prefix, id, name, subjects, periods) {
				var total = 0;
				for (var day = 0; day < 7; day++) {
					if (!((day === 0 && db.holidays.sunday) || (day === 5 && db.holidays.friday) || (day === 6 && db.holidays.saturday))) total += num(db.periods["periods_day_" + day]);
				}
				var html = "<tr><td>" + esc(name) + '</td><td id="' + prefix + id + '_Total" class="cell-total">' + total + '</td><td id="' + prefix + id + '_Current" class="cell-current">' + sum(subjects.map(function (s) { return periods[s]; })) + "</td>";
				for (var i = 1; i <= 8; i++) {
					var s = subjects[i - 1];
					html += s ? '<td><span id="' + prefix + id + "_Subject_" + i + '_Name" class="cell-subject-name">' + esc(subjectName(s)) + '</span> <input type="number" name="periods_' + id + "_" + i + '" id="' + prefix + id + "_Subject_" + i + '_Periods" class="cell-periods" min="0" max="' + (prefix === "class_" ? 12 : 48) + '" aria-label="' + esc(name + ", " + subjectName(s)) + '" value="' + num(periods[s]) + '"></td>' : '<td class="disabled"></td>';
				}
				return html + "</tr>";
			};
			var body = "";
			for (var c = 1; c <= 15; c++) body += row("class_", c, className(c), subjectsOf(c), db.classPeriods[c] || {});
			$("#timeTableClassSubjectTable tbody").html(body);
			$("#timeTableTeacherSubjectTable tbody").html(teachers().map(function (t) {
				return row("teacher_", t.id, t.name, t.subjects, db.teacherPeriods[t.id] || {});
			}).join(""));
			$(document).trigger("timeTableChanged");
		},
		studyScheme: function () {
			var classId = $("#studySchemeEditTab input[name=class]").val() || 11;
			$("#studySchemeEditMethod, #studySchemeViewMethod").val("termwise");
			$("#studySchemeEditClass, #studySchemeViewClass").val(classId);
			$("form[name=studySchemeEditMethodChange], form[name=studySchemeViewMethodChange]").submit();
		},
		dateSheet: function () {
			showDateSheet(asked.dateSheet || { term: 6, by: "classes" });
			if (!$("#dateSheetCreateTable tbody tr").length) {
				$("#dateSheetCreateExamStart").val("19/2/2018");
				$("#dateSheetCreateSelectTerm").val(6);
				var editor = dateSheetEditor(6, readDate("19/2/2018"), "classes");
				$("#dateSheetCreateTab h4").text("Class Date Sheet: Term 6");
				$("#dateSheetCreateTable thead").html(editor.tableHeader);
				$("#dateSheetCreateTable tbody").html(editor.tableBody);
				$("#dateSheetCreateTable tbody tr").each(function () { $(this).find("select").first().change(); });
				$("#dateSheetCreateSave, #dateSheetCreateAddDay, #dateSheetCreateRemoveDay").prop("disabled", false);
			}
		},
		results: function () {
			$("form[name=resultsEditSelectionForm]").submit();
			if (termSheet({ year: $("#resultsViewSelectYear").val(), term: $("#resultsViewSelectTerm").val(), "class": $("#resultsViewSelectClass").val() })) $("form[name=resultsViewSelectionForm]").submit();
			if (finalSheet({ year: $("#resultsViewFinalSelectYear").val(), "class": $("#resultsViewFinalSelectClass").val() })) $("form[name=resultsViewFinalSelectionForm]").submit();
		},
		reminders: function () {
			$("#remindersListTab tbody").html(db.reminders.map(function (r) {
				return "<tr>" + cells([r.by, r.message, r.from, r.to, r.target]) + links("reminders", r.id, "reminders-list-link", ["Edit", "Delete"]) + "</tr>";
			}).join("") || empty(6, "No reminders yet."));
			$("#remindersScheduleSelectMonth").val($("#reminderScheduleMonth").val());
			$("form[name=remindersScheduleChangeMonth]").submit();
		},
		settings: function () {
			var set = function (form, values) {
				$.each(values, function (name, value) {
					var field = $("form[name=" + form + "]").find('[name="' + name + '"]').not("[type=hidden]");
					if (field.is("[type=checkbox]")) field.prop("checked", !!value);
					else field.val(value);
				});
			};
			set("settingsGeneralInformationForm", db.school);
			set("settingsGeneralSoftwareSettingsForm", db.software);
			set("editLeaves", db.holidays);
			set("editPeriods", db.periods);
			["sunday", "friday", "saturday"].forEach(function (name) {
				$("#editPeriodsDay" + { sunday: 0, friday: 5, saturday: 6 }[name]).prop("disabled", db.holidays[name]);
			});
			var session = { start_month: db.session.start, pass_percentage: db.session.pass, number_of_terms: db.session.terms.length };
			for (var t = 1; t <= 6; t++) {
				var term = db.session.terms[t - 1] || ["", "", ""];
				session["term_" + t + "_start"] = term[0];
				session["term_" + t + "_end"] = term[1];
				session["term_" + t + "_weight"] = term[2];
			}
			set("editSession", session);
			$("#editSessionNumberTerms").change();
			var names = ["second", "third", "fourth", "fifth"], fees = { late_fee_date: db.feeRules.late_fee_date, late_fee_daily_fine: db.feeRules.late_fee_daily_fine };
			names.forEach(function (name, i) { fees[name + "_sibling_concession"] = db.feeRules.siblings[i]; });
			set("editFeeSettings", fees);
			for (var i = 1; i <= 20; i++) $("#settingsSubjectNamesSubject" + i).val(subjectName(i));
			$("#settingsSubjectNamesList").val(JSON.stringify(db.subjects));
			var subjects = db.subjects.map(function (name, i) { return [i + 1, name]; }).filter(function (s) { return s[1]; });
			$("select[name=subject], select[name^=subject_]").not(".time-table-select-subject").each(function () { refill(this, subjects); });
			var ranges = db.leaves.filter(function (l) { return l.to; }), dates = db.leaves.filter(function (l) { return !l.to; });
			var remove = function (l) { return "<td>" + link("leavesDelete", l.id, "leaves-list-link") + "</td>"; };
			$("#editLeavesDateRangesTable tbody").html(ranges.map(function (l) { return "<tr>" + cells([l.id, l.from, l.to]) + remove(l) + "</tr>"; }).join("") || empty(4, "No Existing Ranges."));
			$("#editLeavesDateTable tbody").html(dates.map(function (l) { return "<tr>" + cells([l.id, l.from]) + remove(l) + "</tr>"; }).join("") || empty(3, "No Existing Dates."));
			$.each(db.logos, function (id, src) { $("#" + id).attr("src", src); });
		},
		users: function () {
			$("#usersListTab tbody").html(userRows(asked.users) || empty(3, "No users match."));
		},
		logs: function () {
			$("#logsMain tbody").html(logRows({}));
		}
	};
	// Keeps a menu's "- None -" or "- Any -" and swaps the rest.
	function refill(select, list) {
		var value = $(select).val();
		var first = $(select).children().filter(function () { return !/^\d+$/.test(this.value); });
		$(select).html(first).append(options(list)).val(value);
		if ($(select).val() == null) select.selectedIndex = 0;
	}
	function showDateSheet(q) {
		var table = dateSheetTable(q.term, q.by), sections = /section/i.test(q.by);
		if (!table) return;
		$("#dateSheetViewSelectTerm").val(q.term);
		$("#dateSheetViewSelectBy").val(sections ? "sections" : "classes");
		$("#dateSheetViewTab h4").text((sections ? "Section" : "Class") + " Date Sheet: Term " + q.term);
		$("#dateSheetViewTable thead").html(table.tableHeader);
		$("#dateSheetViewTable tbody").html(table.tableBody);
		$("#dateSheetViewPrint").prop("disabled", false);
	}

	// Sections are drawn when they are first opened, and again after a change.
	var stale = {};
	function redraw(names) {
		names.forEach(function (name) { stale[name] = true; });
		drawOpen();
	}
	function drawOpen() {
		var open = ($("#sideBarList .active").attr("id") || "homeButton").replace("Button", "");
		// The search box shows the student list from any section, and other sections' menus list students and staff.
		["home", "student", "staff", "settings", open].forEach(function (name) {
			if (stale[name] && draw[name]) {
				stale[name] = false;
				draw[name]();
			}
		});
	}

	// Details and Edit show the record last picked, or the first one, rather than an empty form.
	var fresh = {}, picked = {};
	function showPicked(name) {
		if (fresh[name] || !/(Details|Edit)$/.test(name)) return;
		var all = $('a[id^="' + name + 'Link["]'), last = all.filter(function () { return this.id === name + "Link[" + picked[name] + "]"; });
		if (!all.length) return;
		fresh[name] = true;
		(last.length ? last : all).first().click();
	}

	/* ---------------- Answers ---------------- */

	var DONE = {};
	function toast(text) {
		$("#messageBox span").text(text);
		window.flashMessage();
	}
	// A change went through: say so, redraw, and open the tab that shows it.
	function done(text, sections, tab) {
		save();
		fresh = {};
		$("#loadingScreen").stop(true, true).fadeOut(200);
		$(".warning-modal-bg:visible").fadeOut(200);
		redraw(["home", "logs"].concat(sections || []));
		if (tab) $("#" + tab + "Button").click();
		toast(text);
		return DONE;
	}
	function refuse(text) {
		$("#loadingScreen").stop(true, true).fadeOut(200);
		$(".warning-modal-bg:visible").fadeOut(200);
		toast(text);
		return DONE;
	}

	var on = {};

	on.logOut = function () {
		log("Logout", "User");
		save();
		location.href = "Login.html";
		return DONE;
	};

	/* Students */

	function personOut(p, home) {
		p = p || {};
		var out = { ID: p.id, Name: p.name, NIC: p.nic, Qualification: p.qualification, Field: p.field, Income: p.income, Email: p.email, Mobile_Phone: p.mobile, Relation: p.relation };
		out[home ? "Home_Phone" : "Office_Phone"] = p.phone;
		// A missing value has to clear what the last person left in the field.
		$.each(out, function (key, value) { if (value == null) out[key] = ""; });
		return out;
	}
	on.studentSelect = on.studentSearch = function (q) {
		var rows = studentRows(q);
		if (rows) asked.student = q;
		return rows;
	};
	on.studentAwSelect = on.studentAwSearch = awRows;
	on.studentDetails = on.studentEdit = function (q) {
		var s = byId(db.students, q.id);
		return {
			ID: s.id, Registration_Number: s.reg, Name: s.name, Image: s.picture, Class: { Name: className(s.class) }, Section: { Name: sectionName(s.section) },
			Class_ID: s.class, Section_ID: s.section, Gender: s.gender, Date_Of_Birth: s.born, Phone_Number: s.phone, Email: s.email, Address: s.address,
			Fee_Concession: s.concession, Admission_Date: s.admitted, Admission_Class: s.admittedClass, Withdrawal_Date: s.left, Withdrawal_Class: s.leftClass,
			Last_Passed_Class: s.leftClass ? className(s.leftClass) : "", Father: personOut(byId(db.fathers, s.father)), Mother: personOut(byId(db.mothers, s.mother), true), Guardian: personOut(byId(db.guardians, s.guardian))
		};
	};
	on.studentHint = function (q) {
		return db[q.source + "s"].filter(function (p) {
			return p.name.toLowerCase().indexOf(q.name.toLowerCase()) !== -1;
		}).map(function (p) { return personOut(p); });
	};
	on.studentHintOption = function (q) {
		return personOut(byId(db[q.source + "s"], q.id), q.source === "mother");
	};
	function readPerson(kind, q) {
		var list = db[kind + "s"], from = kind === "guardian" && q.guardian_checkbox ? "father" : kind;
		var get = function (key) { return q[from + "_" + key] || ""; };
		if (!get("name")) return null;
		var id = idOrNull(q[kind + "_id"]);
		var p = id && byId(list, id);
		if (!p) list.push(p = { id: nextId(list) });
		$.extend(p, {
			name: get("name"), nic: get("nic"), qualification: get("qualification"), field: get("field"), income: get("income"), email: get("email"),
			phone: get(from === "mother" ? "home_phone" : "office_phone"), mobile: get("mobile_phone"), relation: from === "father" ? "Father" : get("relation")
		});
		return p.id;
	}
	function writeStudent(s, q) {
		$.extend(s, {
			reg: q.registration_number, name: q.name, class: +q["class"], section: +q.section, gender: q.gender, born: q.date_of_birth || "", phone: q.phone_number || "",
			email: q.email || "", address: q.address || "", concession: num(q.fee_concession), admitted: q.admission_date || "", admittedClass: idOrNull(q.admission_class),
			left: q.withdrawal_date || "", leftClass: idOrNull(q.withdrawal_class),
			father: readPerson("father", q), mother: readPerson("mother", q), guardian: readPerson("guardian", q)
		});
		if (q.picture_source) s.picture = q.picture_source;
	}
	function regTaken(q, id) {
		return db.students.some(function (s) { return s.id !== id && s.reg.toLowerCase() === q.registration_number.trim().toLowerCase(); });
	}
	on.addStudent = function (q) {
		if (regTaken(q)) return refuse("That Reg. No. belongs to another student.");
		var s = { id: nextId(db.students), picture: "" };
		writeStudent(s, q);
		db.students.push(s);
		asked.student = {};
		log("Add", "Student");
		$("form[name=addStudent]")[0].reset();
		$("#studentAddTab input[type=hidden]").val("");
		$("#studentAddImage").attr("src", "Images/student-default.png");
		$(".student-add-guardian input").slice(2).prop("disabled", false);
		return done("Student added: " + s.name + ".", ["student", "fee", "timeTable"], "studentList");
	};
	on.editStudent = function (q) {
		var s = byId(db.students, q.id);
		if (!s) return refuse("Pick a student from the list first.");
		if (regTaken(q, s.id)) return refuse("That Reg. No. belongs to another student.");
		writeStudent(s, q);
		log("Edit", "Student");
		return done("Student updated: " + s.name + ".", ["student", "fee", "attendance", "timeTable"], "studentList");
	};
	on.studentDelete = function (q) {
		var id = +q.id;
		db.students = without(db.students, id);
		db.fees = db.fees.filter(function (f) { return f.student !== id; });
		["students", "periods", "times"].forEach(function (kind) {
			db.attendance[kind] = db.attendance[kind].filter(function (r) { return r.who !== id; });
		});
		$.each(db.results, function (key, r) { delete r.marks[id]; });
		$.each(db.finals, function (key, r) { delete r.marks[id]; });
		log("Delete", "Student");
		return done("Student deleted.", ["student", "fee", "attendance", "timeTable", "results"], "studentList");
	};

	/* Fees */

	on.feeSelect = on.feeSearch = function (q) {
		var rows = feeRows(q);
		if (rows) asked.fee = q;
		return rows;
	};
	on.feeDetails = on.feeEdit = function (q) {
		var f = byId(db.fees, q.id), s = byId(db.students, f.student);
		var out = { ID: f.id, Student: { Registration_Number: s.reg, Name: s.name }, Month: f.month, Year: f.year, Class: className(f.class), Section: sectionName(f.section), Balance: f.balance, Concession: f.concession, Sibling_Concession: f.sibling, Paid: f.paid };
		FEES.forEach(function (key) {
			out[key.replace(/(^|_)[a-z]/g, function (c) { return c.toUpperCase(); })] = num(f[key]);
		});
		return out;
	};
	function readFee(fee, q) {
		FEES.forEach(function (key) { if (key in q) fee[key] = num(q[key]); });
		fee.paid = num(q.paid);
	}
	on.addFee = function (q) {
		var s = byId(db.students, q.student_id);
		if (!s) return refuse("There is no student with the ID " + q.student_id + ".");
		if (db.fees.some(function (f) { return f.student === s.id && f.year == q.year && f.month == q.month; })) return refuse(s.name + " already has a fee record for that month.");
		var fee = newFee(s, +q.year, +q.month);
		fee["class"] = +q["class"];
		fee.section = +q.section;
		readFee(fee, q);
		db.fees.push(fee);
		asked.fee = { year: q.year, month: q.month };
		log("Add", "Fee");
		$("form[name=addFee]")[0].reset();
		return done("Fee record added for " + s.name + ".", ["fee"], "feeList");
	};
	on.editFee = function (q) {
		var fee = byId(db.fees, q.id);
		if (!fee) return refuse("Pick a fee record from the list first.");
		readFee(fee, q);
		log("Edit", "Fee");
		return done("Fee record updated.", ["fee"], "feeList");
	};
	on.feeDelete = function (q) {
		db.fees = without(db.fees, q.id);
		log("Delete", "Fee");
		return done("Fee record deleted.", ["fee"], "feeList");
	};
	on.generateFees = function (q) {
		// The class menu only shows for some selections. Without it, bill everyone.
		var some = /^class/.test($("#feeListSelectionMethod").val());
		var count = makeFees(some ? q["class"] : LEFT, +q.year, +q.month);
		if (!count) return refuse("There are no students in that class.");
		asked.fee = some ? { method: "class", "class": q["class"], year: q.year, month: q.month } : { year: q.year, month: q.month };
		log("Generate", "Fee");
		return done("Fees generated for " + count + (count === 1 ? " student." : " students."), ["fee"], "feeList");
	};
	on.loadGeneralFee = function (q) {
		var fee = db.generalFees[(q.clas || 1) + "_" + q.month];
		if (!fee) return "";
		var out = {};
		FEES.forEach(function (key) {
			out[key.replace(/(^|_)[a-z]/g, function (c) { return c.toUpperCase(); })] = num(fee[key]);
		});
		return out;
	};
	on.addOrUpdateGeneralFees = function (q) {
		var fee = {};
		FEES.forEach(function (key) { if (key in q) fee[key] = num(q[key]); });
		db.generalFees[(q["class"] || 1) + "_" + q.month] = fee;
		log("Edit", "General_Fee");
		return done("General fees saved for class " + className(q["class"]) + ", " + MONTHS[q.month] + ".");
	};

	/* Attendance */

	[["students", "Students"], ["staff", "Staff"], ["periods", "Periods"], ["times", "Times"]].forEach(function (a) {
		var kind = a[0], name = "attendance" + a[1], target = "Attendance";
		on[name + "Select"] = on[name + "Search"] = function (q) {
			var table = attendanceTable(kind, q);
			if (table) asked[name] = q;
			return table;
		};
		on["updateAttendance" + a[1]] = function (q) {
			updateAttendance(kind, q);
			log("Edit", target);
			return done("Attendance saved.", ["attendance"]);
		};
		on[name + "Delete"] = function (q) {
			db.attendance[kind] = without(db.attendance[kind], q.id);
			log("Delete", target);
			return done("Attendance record deleted.", ["attendance"]);
		};
		on["generateAttendance" + a[1]] = function (q) {
			if (kind === "periods" && +q.day > daysIn(q.year, q.month)) return refuse(MONTHS[q.month] + " has no day " + q.day + ".");
			if (kind === "periods" && isLeave(new Date(q.year, q.month - 1, q.day))) return refuse("That day is a leave.");
			var people = kind === "staff" ? pickStaff(q) : pickStudents(q).filter(function (s) { return s.class !== LEFT; });
			if (!people.length) return refuse("Nobody matches that selection.");
			makeAttendance(kind, people, +q.year, +q.month, kind === "periods" ? +q.day : 0);
			asked[name] = q;
			log("Generate", target);
			return done("Attendance generated for " + people.length + ". Mark who was away, then save.", ["attendance"]);
		};
		on["addAttendance" + a[1]] = function (q) {
			var id = q.student_id || q.staff_id, person = byId(kind === "staff" ? db.staff : db.students, id);
			if (!person) return refuse("There is no " + (kind === "staff" ? "staff member" : "student") + " with the ID " + id + ".");
			if (kind === "periods" && +q.day > daysIn(q.year, q.month)) return refuse(MONTHS[q.month] + " has no day " + q.day + ".");
			makeAttendance(kind, [person], +q.year, +q.month, kind === "periods" ? +q.day : 0);
			var row = db.attendance[kind][db.attendance[kind].length - 1], given = { "id[0]": row.id };
			$.each(q, function (key, value) { if (/^(day|period)_/.test(key)) given[key + "[0]"] = value; });
			updateAttendance(kind, given);
			for (var i = 0; i < row.days.length; i++) {
				if (kind !== "periods" && isLeave(new Date(q.year, q.month - 1, i + 1))) row.days[i] = kind === "times" ? ["", ""] : "L";
			}
			asked[name] = kind === "staff" ? { name: person.name, year: q.year, month: q.month } : { method: "registration", registration: person.reg, year: q.year, month: q.month, day: q.day };
			log("Add", target);
			$("form[name=addAttendance" + a[1] + "]")[0].reset();
			return done("Attendance added for " + person.name + ".", ["attendance"], name);
		};
	});

	/* Payroll and staff */

	on.payrollSelect = on.payrollSearch = function (q) {
		var rows = payrollRows(q);
		if (rows) asked.payroll = q;
		return rows;
	};
	on.payrollDetails = on.payrollEdit = function (q) {
		var p = byId(db.payroll, q.id), t = byId(db.staff, p.staff);
		return { ID: p.id, Name: t.name, Staff: { Name: t.name, Role: t.role, Gender: t.gender }, Year: p.year, Month: p.month, Balance: p.balance, Salary: p.salary, Bonus: p.bonus, Overtime: p.overtime, Total: payTotal(p), Paid: p.paid };
	};
	on.addPayroll = function (q) {
		var t = byId(db.staff, q.staff_id);
		if (!t) return refuse("There is no staff member with the ID " + q.staff_id + ".");
		if (db.payroll.some(function (p) { return p.staff === t.id && p.year == q.year && p.month == q.month; })) return refuse(t.name + " already has a payroll record for that month.");
		db.payroll.push({ id: nextId(db.payroll), staff: t.id, year: +q.year, month: +q.month, balance: num(q.balance), salary: num(q.salary), bonus: num(q.bonus), overtime: num(q.overtime), paid: num(q.paid) });
		asked.payroll = { year: q.year, month: q.month };
		log("Add", "Payroll");
		$("form[name=addPayroll]")[0].reset();
		return done("Payroll record added for " + t.name + ".", ["payroll"], "payrollList");
	};
	on.editPayroll = function (q) {
		var p = byId(db.payroll, q.id);
		if (!p) return refuse("Pick a payroll record from the list first.");
		["salary", "bonus", "overtime", "paid"].forEach(function (key) { p[key] = num(q[key]); });
		log("Edit", "Payroll");
		return done("Payroll record updated.", ["payroll"], "payrollList");
	};
	on.payrollDelete = function (q) {
		db.payroll = without(db.payroll, q.id);
		log("Delete", "Payroll");
		return done("Payroll record deleted.", ["payroll"], "payrollList");
	};
	on.generatePayroll = function (q) {
		makePayroll(+q.year, +q.month);
		asked.payroll = { year: q.year, month: q.month };
		log("Generate", "Payroll");
		return done("Payroll generated for " + db.staff.length + " staff.", ["payroll"], "payrollList");
	};
	on.staffSelect = on.staffSearch = function (q) {
		var rows = staffRows(q);
		if (rows) asked.staff = q;
		return rows;
	};
	on.staffDetails = on.staffEdit = function (q) {
		var t = byId(db.staff, q.id), teacher = { Qualification: t.qualification, Field: t.field };
		for (var i = 1; i <= 8; i++) {
			teacher["Subject_" + i] = t.subjects[i - 1] || "null";
			teacher["Subject_" + i + "_Name"] = subjectName(t.subjects[i - 1]);
		}
		return { ID: t.id, Name: t.name, Role: t.role, Salary: t.salary, Gender: t.gender, Teacher: t.role === "teacher" ? teacher : null };
	};
	function readSubjects(q) {
		var list = [];
		for (var i = 1; i <= 8; i++) if (idOrNull(q["subject_" + i])) list.push(+q["subject_" + i]);
		return list;
	}
	function writeStaff(t, q) {
		var teaches = q.role === "teacher";
		$.extend(t, { name: q.name, role: q.role, salary: num(q.salary), gender: q.gender, qualification: teaches ? q.qualification || "" : "", field: teaches ? q.field || "" : "", subjects: teaches ? readSubjects(q) : [] });
	}
	on.addStaff = function (q) {
		var id = nextId(db.staff), t = { id: id, phone: "+44 1632 9600" + (10 + id % 90), email: q.name.toLowerCase().replace(/[^a-z]+/g, ".") + "@hogwarts.example" };
		writeStaff(t, q);
		db.staff.push(t);
		asked.staff = {};
		log("Add", "Staff");
		$("form[name=addStaff]")[0].reset();
		return done("Staff member added: " + t.name + ".", ["staff", "payroll", "timeTable"], "staffList");
	};
	on.editStaff = function (q) {
		var t = byId(db.staff, q.id);
		if (!t) return refuse("Pick a staff member from the list first.");
		writeStaff(t, q);
		// They can't keep a period in a subject they no longer teach.
		db.timeTable.forEach(function (row) {
			row.slots = row.slots.map(function (slot) { return slot && slot[1] === t.id && t.subjects.indexOf(slot[0]) === -1 ? 0 : slot; });
		});
		log("Edit", "Staff");
		return done("Staff member updated: " + t.name + ".", ["staff", "payroll", "attendance", "timeTable"], "staffList");
	};
	on.staffDelete = function (q) {
		var id = +q.id;
		db.staff = without(db.staff, id);
		db.payroll = db.payroll.filter(function (p) { return p.staff !== id; });
		db.attendance.staff = db.attendance.staff.filter(function (r) { return r.who !== id; });
		db.timeTable.forEach(function (row) {
			row.slots = row.slots.map(function (slot) { return slot && slot[1] === id ? 0 : slot; });
		});
		$.each(db.incharge, function (key, who) { if (who === id) delete db.incharge[key]; });
		log("Delete", "Staff");
		return done("Staff member deleted.", ["staff", "payroll", "attendance", "timeTable"], "staffList");
	};

	/* Time table */

	function eightSubjects(row, list) {
		for (var i = 1; i <= 8; i++) row["Subject_" + i] = list[i - 1] || null;
		return row;
	}
	on.loadTimeTableData = function () {
		var details = {}, periods = {}, bySection = db.timeTable.some(function (row) { return row.section !== null; });
		for (var c = 1; c <= 15; c++) {
			details["Class_" + c] = [eightSubjects({ Section_ID: null }, subjectsOf(c))];
			for (var s = 1; s <= 5; s++) details["Class_" + c].push(eightSubjects({ Section_ID: s }, subjectsOf(c, s)));
		}
		for (var d = 0; d < 7; d++) periods["day_" + d] = num(db.periods["periods_day_" + d]);
		return {
			students: active().map(function (s) { return { Class_ID: s.class, Section_ID: s.section }; }),
			teachers: teachers().map(function (t) { return { ID: t.id, Name: esc(t.name), Teacher: eightSubjects({}, t.subjects) }; }),
			CSDetails: details,
			leaveSunday: db.holidays.sunday ? [1] : [], leaveFriday: db.holidays.friday ? [1] : [], leaveSaturday: db.holidays.saturday ? [1] : [],
			periods: periods,
			method: bySection ? "Section" : "Class",
			time_table: db.timeTable.map(function (row) {
				var out = { Class_ID: row.class, Section_ID: row.section, Day_ID: row.day };
				for (var i = 1; i <= 8; i++) {
					var slot = row.slots[i - 1];
					out["Period_" + i + "_Subject_ID"] = slot ? slot[0] : null;
					out["Period_" + i + "_Teacher_ID"] = slot ? slot[1] : null;
				}
				return out;
			}),
			CSSchedule: Object.keys(details).map(function (key, i) {
				var out = { Class_ID: i + 1 };
				db.subjects.forEach(function (name, s) { out["Subject_" + (s + 1) + "_Periods"] = num((db.classPeriods[i + 1] || {})[s + 1]); });
				return out;
			}),
			TSSchedule: teachers().map(function (t) {
				var out = { Teacher_ID: t.id };
				for (var i = 1; i <= 8; i++) out["Subject_" + i + "_Periods"] = num((db.teacherPeriods[t.id] || {})[t.subjects[i - 1]]);
				return out;
			})
		};
	};
	on.editClassSubjectSchedule = function (q) {
		for (var c = 1; c <= 15; c++) {
			db.classPeriods[c] = {};
			subjectsOf(c).forEach(function (s, i) { db.classPeriods[c][s] = num(q["periods_" + c + "_" + (i + 1)]); });
		}
		log("Edit", "Time_Table");
		return done("Class schedule saved.", ["timeTable"]);
	};
	on.editTeacherSubjectSchedule = function (q) {
		teachers().forEach(function (t) {
			db.teacherPeriods[t.id] = {};
			t.subjects.forEach(function (s, i) { db.teacherPeriods[t.id][s] = num(q["periods_" + t.id + "_" + (i + 1)]); });
		});
		log("Edit", "Time_Table");
		return done("Teacher schedule saved.", ["timeTable"]);
	};
	on.editTimeTable = function (q) {
		var bySection = q.method === "Section", day = +q.day;
		// A week is planned by class or by section, never a mix.
		db.timeTable = db.timeTable.filter(function (row) { return (row.section !== null) === bySection && row.day !== day; });
		classRows(bySection).forEach(function (row) {
			var slots = [], at = row.class + (bySection ? "_" + row.section : "") + "_";
			for (var i = 1; i <= 8; i++) {
				var subject = +q["subject_" + at + i], teacher = +q["teacher_" + at + i];
				slots.push(subject ? [subject, teacher || null] : 0);
			}
			db.timeTable.push({ class: row.class, section: row.section, day: day, slots: slots });
		});
		log("Edit", "Time_Table");
		return done("Time table saved.", ["timeTable"]);
	};
	on.timeTableAbsences = function (q) {
		if (isLeave(new Date(q.year, q.month - 1, startOfToday().getDate()))) return "leave";
		return db.attendance.staff.filter(function (row) { return row.year == q.year && row.month == q.month; }).map(function (row) {
			var days = {};
			row.days.forEach(function (mark, i) { days["Day_" + (i + 1)] = mark === "P" ? 1 : 0; });
			return { ID: row.who, Attendance: days };
		});
	};

	/* Study scheme, date sheets and results */

	on.loadStudySchemeTermwiseEdit = function (q) { return schemeTable("termwise", q.class_id, true); };
	on.loadStudySchemeWeeklyEdit = function (q) { return schemeTable("weekly", q.class_id, true); };
	on.loadStudySchemeTermwiseView = function (q) { return schemeTable("termwise", q.class_id); };
	on.loadStudySchemeWeeklyView = function (q) { return schemeTable("weekly", q.class_id); };
	["termwise", "weekly"].forEach(function (method) {
		on["editStudyScheme" + method.charAt(0).toUpperCase() + method.slice(1)] = function (q) {
			$.each(q, function (key, value) {
				if (key.indexOf("course_") === 0) db.scheme[method][key.slice(7)] = value;
			});
			log("Edit", "Study_Scheme");
			return done("Study scheme saved for class " + className(q["class"]) + ".");
		};
	});

	on.dateSheetCreateTable = function (q) { return dateSheetEditor(+q.term, readDate(q.start_date), q.by); };
	on.dateSheetViewTable = function (q) { return dateSheetTable(q.term, q.by); };
	on.dateSheetAddDay = function (q) {
		var next = workingDays(addDays(new Date(q.lastDate), 1), termDates(+q.term).end, 1)[0], n = +q.days + 1;
		return next ? { headerCell: examDay(next, n), tableBody: classRows(q.bySection === true).map(function (row) { return examCell(row, n); }) } : null;
	};
	on.createDateSheet = function (q) {
		var sheet = { days: [], exams: {} };
		for (var n = 1; n <= +q.days; n++) sheet.days.push(dateText(new Date(q["day_" + n + "_Date"])));
		$.each(q, function (key, value) {
			var m = /^(class_.+)_Day_(\d+)_Exam$/.exec(key);
			if (m && value !== "None") sheet.exams[m[1] + "_" + m[2]] = value;
		});
		db.dateSheets[sheetKey(q.term, q.by)] = sheet;
		asked.dateSheet = { term: q.term, by: q.by };
		log("Add", "Date_Sheet");
		return done("Date sheet saved for term " + q.term + ".", ["dateSheet", "reminders"], "dateSheetView");
	};

	on.resultsEditTable = resultsEditTable;
	on.resultsViewTable = termTable;
	on.resultsViewFinalTable = finalTable;
	on.resultsEditSave = function (q) {
		var key = sessionYear() + "_" + q.term + "_" + q["class"], result = db.results[key] || { max: [], marks: {} };
		var count = subjectsOf(q["class"], q.by === "sections" ? q.section : 0).length;
		var row = function (prefix) {
			var list = [];
			for (var i = 1; i <= count; i++) list.push(num(q[prefix + i]));
			if ("subject_Subject_9" in q) list.push(num(q[prefix + 9]));
			return list;
		};
		result.max = row("total_Subject_");
		if ("subject_Subject_9" in q) result.extra = q.subject_Subject_9 || "Extra";
		else delete result.extra;
		resultStudents(q).forEach(function (s) { result.marks[s.id] = row("marks_Student_" + s.id + "_Subject_"); });
		db.results[key] = result;
		log("Edit", "Results");
		$("#resultsViewSelectYear").val(sessionYear());
		$("#resultsViewSelectTerm").val(q.term);
		$("#resultsViewSelectClass").val(q["class"]);
		$("#resultsViewSelectBy").val(q.by).change();
		$("#resultsViewSelectSection").val(q.section);
		return done("Results saved.", ["results"], "resultsView");
	};
	on.resultsFinalGenerate = function (q) {
		if (!makeFinal(q.year, q["class"])) return refuse("Final results need marks for every term, and class " + className(q["class"]) + " doesn't have them all for " + q.year + ".");
		log("Generate", "Results_Final");
		return done("Final results generated.", ["results"]);
	};

	/* Reminders and the academic schedule */

	on.loadAcademicScheduleData = function () {
		var sheets = [], periods = {};
		$.each(db.dateSheets, function (key, sheet) {
			for (var i = 0; i < sheet.days.length; i += 8) {
				var row = {};
				sheet.days.slice(i, i + 8).forEach(function (day, n) { row["Date_" + (n + 1)] = readDate(day); });
				sheets.push(row);
			}
		});
		for (var d = 0; d < 7; d++) periods["day_" + d] = num(db.periods["periods_day_" + d]);
		return {
			leaves: {
				leaveSunday: db.holidays.sunday ? [1] : [], leaveFriday: db.holidays.friday ? [1] : [], leaveSaturday: db.holidays.saturday ? [1] : [],
				leavesRange: db.leaves.filter(function (l) { return l.to; }).map(function (l) { return { Date_From: readDate(l.from), Date_To: readDate(l.to) }; }),
				leavesDate: db.leaves.filter(function (l) { return !l.to; }).map(function (l) { return { Date: readDate(l.from) }; }),
				settings: { session: { session_start_month: db.session.start }, periods: periods }
			},
			events: db.events.map(function (e) { return { Month: e.Month, Day: e.Day, Event: esc(e.Event) }; }), dateSheet: sheets
		};
	};
	function dropEvent(q) {
		db.events = db.events.filter(function (e) { return e.Month != q.month || e.Day != q.day; });
	}
	on.saveScheduleEvent = function (q) {
		dropEvent(q);
		db.events.push({ Month: +q.month, Day: +q.day, Event: q.event });
		log("Add", "Event");
		save();
		return "";
	};
	on.removeScheduleEvent = function (q) {
		dropEvent(q);
		log("Delete", "Event");
		save();
		return "";
	};
	on.reminderEdit = function (q) {
		var r = byId(db.reminders, q.id);
		return { ID: r.id, Message: r.message, Start_Date: r.from, End_Date: r.to, Target: r.target };
	};
	function writeReminder(r, q) {
		$.extend(r, { message: q.message, from: q.start_date, to: q.end_date, target: q.target });
	}
	on.addReminder = function (q) {
		if (readDate(q.end_date) < readDate(q.start_date)) return refuse("The end date is before the start date.");
		var r = { id: nextId(db.reminders), by: USER };
		writeReminder(r, q);
		db.reminders.unshift(r);
		log("Add", "Reminder");
		$("form[name=addReminder]")[0].reset();
		return done("Reminder added.", ["reminders"], "remindersList");
	};
	on.editReminder = function (q) {
		var r = byId(db.reminders, q.id);
		if (!r) return refuse("Pick a reminder from the list first.");
		if (readDate(q.end_date) < readDate(q.start_date)) return refuse("The end date is before the start date.");
		writeReminder(r, q);
		log("Edit", "Reminder");
		return done("Reminder updated.", ["reminders"], "remindersList");
	};
	on.reminderDelete = function (q) {
		db.reminders = without(db.reminders, q.id);
		log("Delete", "Reminder");
		return done("Reminder deleted.", ["reminders"], "remindersList");
	};

	/* Messaging */

	function contacts(students, who, key) {
		var out = [], add = function (p) {
			var text = p && p[key] && esc(p.name + "(" + p[key] + ")");
			if (text && out.indexOf(text) === -1) out.push(text);
		};
		// Parents have two numbers, and a text goes to the mobile one.
		var parentKey = key === "phone" ? "mobile" : key;
		var addParent = function (p) { if (p) { var copy = { name: p.name }; copy[key] = p[parentKey] || p[key]; add(copy); } };
		students.forEach(function (s) {
			if (who === "all" || who === "student") add(s);
			if (who === "all" || who === "parents") addParent(byId(db.fathers, s.father));
			if (who === "all" || who === "parents" || who === "mother") addParent(byId(db.mothers, s.mother));
			if (who === "guardian") addParent(byId(db.guardians, s.guardian));
		});
		return out;
	}
	function staffContacts(staff, key) {
		return staff.map(function (t) { return esc(t.name + "(" + t[key] + ")"); });
	}
	[["phone", "phoneNumbersSelect", "messagingSMS", "numbers"], ["email", "emailsSelect", "messagingEmails", "emails"]].forEach(function (m) {
		on[m[1]] = function (q) {
			return (q.from === "staff" ? [] : contacts(active(), "all", m[0])).concat(q.from === "students" ? [] : staffContacts(db.staff, m[0]));
		};
		on[m[2] + "StudentSearch"] = on[m[2] + "StudentSelect"] = function (q) {
			return contacts(pickStudents(q), q[m[3]] || "all", m[0]);
		};
		on[m[2] + "StaffSearch"] = on[m[2] + "StaffSelect"] = function (q) {
			return staffContacts(pickStaff(q), m[0]);
		};
	});
	on.sendSMSMessages = on.sendEmailMessages = function () {
		return "This is a demo, so nothing was sent.";
	};

	/* Settings */

	on.schoolInformationChange = function (q) {
		db.school = { name: q.name, address: q.address, phone: q.phone, email: q.email };
		save();
		return "";
	};
	on.softwareSettingsChange = function (q) {
		db.software = { time_attendance: !!q.time_attendance, interactive_messaging: !!q.interactive_messaging };
		save();
		return "";
	};
	on.schoolLogoChange = function (q) {
		var ids = { picture_source_big: "settingsLogoBigImage", picture_source_big_bw: "settingsLogoBigBWImage", picture_source_horizontal: "settingsLogoHorizontalImage", picture_source_horizontal_bw: "settingsLogoHorizontalBWImage" };
		$.each(ids, function (name, id) { if (q[name]) db.logos[id] = q[name]; });
		save();
		return "";
	};
	on.editSubjectNames = function (q) {
		var names = [];
		for (var i = 1; i <= 20; i++) names.push((q["subject_" + i] || "").trim());
		while (names.length && !names[names.length - 1]) names.pop();
		db.subjects = names;
		log("Edit", "Class");
		return done("Subjects saved.", ["settings", "staff", "timeTable", "studyScheme", "results"]);
	};
	on.classSectionDetailsSelect = function (q) {
		var section = idOrNull(q.section_id === "all" ? null : q.section_id), key = q.class_id + "_" + (section || 0);
		return eightSubjects({ ID: key, Class: { Name: className(q.class_id) }, Section: { Name: section ? sectionName(section) : "All" }, Incharge: db.incharge[key] || null }, subjectsOf(q.class_id, section));
	};
	on.editClassSectionDetails = function (q) {
		if (!q.id) return refuse("Pick a class first, then press Select.");
		var c = q.id.split("_")[0], section = q.id.split("_")[1];
		db.classSubjects[q.id] = readSubjects(q);
		// "All" means all: a section's own list would hide the change.
		if (section === "0") for (var s = 1; s <= 5; s++) delete db.classSubjects[c + "_" + s];
		if (idOrNull(q.incharge)) db.incharge[q.id] = +q.incharge;
		else delete db.incharge[q.id];
		db.timeTable.forEach(function (row) {
			if (row.class != c) return;
			var taught = subjectsOf(c, row.section);
			row.slots = row.slots.map(function (slot) { return slot && taught.indexOf(slot[0]) === -1 ? 0 : slot; });
		});
		log("Edit", "Class");
		return done("Class subjects saved.", ["timeTable", "studyScheme", "results"]);
	};
	on.editLeaves = function (q) {
		var added = [], i, id = nextId(db.leaves);
		for (i = 1; i <= +q.ranges; i++) if (q["date_from_" + i]) added.push({ id: id++, from: q["date_from_" + i], to: q["date_to_" + i] });
		for (i = 1; i <= +q.dates; i++) if (q["date_" + i]) added.push({ id: id++, from: q["date_" + i] });
		if (added.some(function (l) { return l.to && readDate(l.to) < readDate(l.from); })) return refuse("A range ends before it starts.");
		db.holidays = { sunday: !!q.sunday, friday: !!q.friday, saturday: !!q.saturday };
		db.leaves = db.leaves.concat(added);
		// The new rows are in the tables now, so take their fields away. main.js counts them down.
		for (i = 0; i < +q.ranges; i++) $("#editLeavesDateRangeRemove").click();
		for (i = 0; i < +q.dates; i++) $("#editLeavesDateRemove").click();
		log("Edit", "Class");
		return done("Leaves saved.", ["settings", "reminders", "attendance", "timeTable"]);
	};
	on.leaveDelete = function (q) {
		db.leaves = without(db.leaves, q.id);
		log("Delete", "Class");
		return done("Leave deleted.", ["settings", "reminders", "attendance", "timeTable"]);
	};
	on.editPeriods = function (q) {
		$.each(q, function (key, value) { if (/^(period|break)/.test(key)) db.periods[key] = value; });
		db.periods["break"] = !!q["break"];
		log("Edit", "Class");
		return done("Periods saved.", ["settings", "reminders", "attendance", "timeTable"]);
	};
	on.editSession = function (q) {
		var terms = [];
		for (var i = 1; i <= +q.number_of_terms; i++) terms.push([q["term_" + i + "_start"], q["term_" + i + "_end"], q["term_" + i + "_weight"]]);
		if (!terms.length) return refuse("Pick the number of terms.");
		if (terms.some(function (t) { return !readDate(t[0]) || !readDate(t[1]) || readDate(t[1]) < readDate(t[0]); })) return refuse("Each term needs a start date and a later end date.");
		db.session = { year: db.session.year, start: +q.start_month, pass: num(q.pass_percentage), terms: terms };
		log("Edit", "Class");
		return done("Session saved.", ["settings", "studyScheme", "results", "reminders"]);
	};
	on.editFeeSettings = function (q) {
		db.feeRules = { late_fee_date: num(q.late_fee_date), late_fee_daily_fine: num(q.late_fee_daily_fine), siblings: ["second", "third", "fourth", "fifth"].map(function (n) { return num(q[n + "_sibling_concession"]); }) };
		log("Edit", "General_Fee");
		return done("Fee settings saved. They apply to the next fees you generate.", ["settings"]);
	};
	on.backUpDatabase = function () {
		log("Backup", "Database");
		save();
		try {
			sessionStorage.setItem(BACKUP, JSON.stringify(db));
		} catch (e) {
			return refuse("This browser has no room for a backup.");
		}
		return done("Database backed up. Restore brings this moment back.");
	};
	on.restoreDatabase = function () {
		var backup = null;
		try {
			backup = sessionStorage.getItem(BACKUP);
		} catch (e) { /* No storage, so no backup. */ }
		if (!backup) return refuse("There is no backup yet. Make one first.");
		db = JSON.parse(backup);
		log("Restore", "Database");
		return done("Database restored.", Object.keys(draw));
	};
	on.setupNewSession = function () {
		if (TODAY.getMonth() + 1 !== (num(db.session.start) + 10) % 12 + 1) return "month";
		if (db.session.promoted) return "year";
		return active().map(function (s) {
			var final = finalSheet({ year: sessionYear(), "class": s.class }), result = final && final.rows.filter(function (r) { return r.id === s.id; })[0];
			var passed = !result || num(result.percent) >= num(db.session.pass), last = s.class === 15;
			var box = function (css, name, on, off) {
				var id = name + "_" + s.id;
				return '<td><input type="checkbox" class="' + css + '" id="' + id + '" name="' + id + '"' + (on ? " checked" : "") + (off ? " disabled" : "") + '><label for="' + id + '" tabindex="0" aria-label="' + (name === "promoted" ? "Promoted" : "Staying") + '"></label></td>';
			};
			return "<tr><td>" + s.id + '<input type="hidden" name="id_' + s.id + '" value="' + s.id + '"></td>' + cells([s.name]) + box("promoted-check", "promoted", passed) + box("staying-check", "staying", !(last && passed), last && passed) +
				'<td><input type="text" name="withdrawal_' + s.id + '" aria-label="Withdrawal date" placeholder="DD/MM/YYYY" value="' + (last && passed ? "28/2/2018" : "") + '"' + (last && passed ? "" : " disabled") + "></td>" + cells([className(s.class), result ? result.percent : ""]) + "</tr>";
		}).join("");
	};
	on.newSessionPromoteStudents = function (q) {
		var moved = 0;
		active().forEach(function (s) {
			if (!("id_" + s.id in q)) return;
			var promoted = "promoted_" + s.id in q, leaving = !("staying_" + s.id in q);
			if (leaving) {
				s.leftClass = promoted || s.class === 1 ? s.class : s.class - 1;
				s.left = q["withdrawal_" + s.id] || dateText(TODAY);
				s.class = LEFT;
			} else if (promoted) {
				s.class = Math.min(15, s.class + 1);
				moved++;
			}
		});
		db.session.promoted = true;
		if (q.date_sheet) db.dateSheets = {};
		if (q.schedule) db.events = [];
		$("#newSessionStudentsPromotionForm").hide();
		log("Edit", "Student");
		return done(moved + " students promoted.", ["student", "fee", "attendance", "timeTable", "results", "dateSheet", "reminders"]);
	};

	/* Users and logs */

	on.usersSearch = function (q) {
		var rows = userRows(q);
		if (rows) asked.users = q;
		return rows;
	};
	on.usersEdit = function (q) {
		var u = db.users.filter(function (u) { return u.name === q.username; })[0];
		return { Username: u.name, Role: u.role, Teacher_ID: u.teacher || null };
	};
	on.addUser = function (q) {
		var name = q.username.trim();
		if (db.users.some(function (u) { return u.name.toLowerCase() === name.toLowerCase(); })) return refuse("That username is taken.");
		// The password is dropped here. The demo keeps none.
		db.users.push({ name: name, role: q.role, teacher: q.role === "Teacher" ? idOrNull(q.teacher) : null });
		asked.users = {};
		log("Add", "User");
		$("form[name=addUser]")[0].reset();
		return done("User added: " + name + ".", ["users"], "usersList");
	};
	on.editUser = function (q) {
		var u = db.users.filter(function (u) { return u.name === q.username; })[0];
		if (!u) return refuse("Pick a user from the list first.");
		u.role = q.role;
		u.teacher = q.role === "Teacher" ? idOrNull(q.teacher) : null;
		log("Edit", "User");
		$("form[name=editUser] input[type=password]").val("");
		return done("User updated: " + u.name + ".", ["users"], "usersList");
	};
	on.userDelete = function (q) {
		db.users = db.users.filter(function (u) { return u.name !== q.username; });
		log("Delete", "User");
		return done("User deleted.", ["users"], "usersList");
	};
	on.logsSelect = logRows;

	/* ---------------- Printing ---------------- */

	// Loaded ahead of time: a print window has to open in the same moment as the click, or the browser blocks it.
	var templates = {};
	["print-list", "attendance-list", "table-print", "fee-slips", "fee-slips-inner", "result_sheet", "result_sheet_inner", "result_sheet_final", "result_sheet_final_inner", "student-details", "student-detail-inner"].forEach(function (name) {
		$.ajax({ url: "print/" + name + ".html", dataType: "text" }).done(function (html) { templates[name] = html; });
	});
	function printPage(name, fill) {
		if (!templates[name]) return "";
		var doc = new DOMParser().parseFromString(templates[name], "text/html");
		var base = doc.createElement("base");
		base.href = new URL("print/", location.href).href;
		doc.head.insertBefore(base, doc.head.firstChild);
		fill(doc);
		$(doc).find("img[src*=school_logo_horizontal_bw]").attr("src", db.logos.settingsLogoHorizontalBWImage || "../Images/school_logo_horizontal_bw.png");
		$(doc.head).append("<style>.demo-print{position:fixed;top:10px;right:10px;padding:8px 20px;font:16px sans-serif;cursor:pointer}@media print{.demo-print{display:none}}</style>");
		$(doc.body).append('<button type="button" class="demo-print" onclick="print()">Print</button>');
		return "<!DOCTYPE html>" + doc.documentElement.outerHTML;
	}
	function printTable(name, title, header, body) {
		if (!body) return "";
		return printPage(name, function (doc) {
			doc.title = title;
			$(doc).find("#printDivHeader h1").text(title);
			$(doc).find("#printDivBody").html('<table id="timeTablePrintTable"><thead>' + header + "</thead><tbody>" + body + "</tbody></table>");
		});
	}
	// One sheet per person, each filled in from an object of id: text.
	function printSheets(name, inner, title, sheets) {
		if (!sheets.length || !templates[inner]) return "";
		return printPage(name, function (doc) {
			doc.title = title;
			sheets.forEach(function (sheet) {
				var part = $("<div>").append($(doc.importNode(new DOMParser().parseFromString(templates[inner], "text/html").body, true)).contents());
				$.each(sheet, function (id, value) {
					if (id === "picture") part.find("#studentDetailsImage, #studentDetailsPicture img").attr("src", value);
					else if (id === "hide") value.forEach(function (row) { part.find("#" + row).remove(); });
					else part.find('[id="' + id + '"]').text(value == null ? "" : value);
				});
				$(doc.body).append(part.contents());
			});
		});
	}
	function picture(s) {
		return s.picture ? (/^data:/.test(s.picture) ? s.picture : "../" + s.picture) : "../Images/student-default.png";
	}
	function head(names) {
		return "<tr>" + cells(names, "th") + "</tr>";
	}
	function body(rows) {
		return rows.map(function (row) { return "<tr>" + cells(row) + "</tr>"; }).join("");
	}
	function monthYear(q) {
		return MONTHS[+q.month] + ", " + q.year;
	}

	on.studentPrint = function (q) {
		var students = pickStudents(q);
		if (q.method === "AD") return printTable("print-list", "Admissions and Withdrawals", head(["ID", "Reg. No.", "Name", "Admission Date", "Admission Class", "Withdrawal Date", "Withdrawal Class"]), awRows(q));
		if (q.method === "List") {
			return printTable("print-list", "Student List", head(["ID", "Reg. No.", "Name", "Father", "Class", "Section", "Gender", "Phone Number"]), body(students.map(function (s) {
				return [s.id, s.reg, s.name, father(s).name, className(s.class), sectionName(s.section), s.gender, s.phone];
			})));
		}
		return printSheets("student-details", "student-detail-inner", "Student Details", students.map(function (s) {
			var sheet = {
				picture: picture(s), studentDetailsID: s.id, studentDetailsRegistrationNumber: s.reg, studentDetailsName: s.name, studentDetailsClass: className(s.class), studentDetailsSection: sectionName(s.section),
				studentDetailsGender: s.gender, studentDetailsDateOfBirth: s.born, studentDetailsPhoneNumber: s.phone, studentDetailsEmail: s.email, studentDetailsAddress: s.address,
				studentDetailsFeeConcession: s.concession, studentDetailsAdmissionDate: s.admitted, studentDetailsLeavingDate: s.left
			};
			[["Father", db.fathers, s.father], ["Mother", db.mothers, s.mother], ["Guardian", db.guardians, s.guardian]].forEach(function (p) {
				var person = byId(p[1], p[2]) || {}, id = "studentDetails" + p[0];
				$.extend(sheet, {});
				sheet[id + "ID"] = person.id;
				sheet[id + "Name"] = person.name;
				sheet[id + "NIC"] = person.nic;
				sheet[id + "Qualification"] = person.qualification;
				sheet[id + "Field"] = person.field;
				sheet[id + "Income"] = person.income;
				sheet[id + "Email"] = person.email;
				sheet[id + (p[0] === "Mother" ? "HomePhone" : "OfficePhone")] = person.phone;
				sheet[id + "MobilePhone"] = person.mobile;
				sheet[id + "Relation"] = person.relation;
			});
			return sheet;
		}));
	};
	on.feePrint = function (q) {
		return printSheets("fee-slips", "fee-slips-inner", "Fee Slips: " + monthYear(q), pickFees(q).map(function (f) {
			var s = byId(db.students, f.student), due = db.feeRules.late_fee_date + "/" + f.month + "/" + f.year;
			return {
				printSectionOneName: db.school.name, printSectionTwoName: db.school.name, studentDetailsID: s.reg, studentDetailsName: s.name, studentDetailsFather: father(s).name, studentDetailsClass: className(f.class), studentDetailsSection: sectionName(f.section),
				studentDetailsMonth: MONTHS[f.month], studentDetailsYear: f.year, feeDetailsBalance: f.balance, feeDetailsTuition: num(f.tuition), feeDetailsAdmission: num(f.admission), feeDetailsSecurity: num(f.security),
				feeDetailsComputerLab: num(f.computer_lab), feeDetailsScienceLab: num(f.science_lab), feeDetailsSports: num(f.sports), feeDetailsLibrary: num(f.library), feeDetailsExams: num(f.exam), feeDetailsAdditional: num(f.additional),
				feeDetailsFine: num(f.fine), feeDetailsLateFine: num(f.late), feeDetailsConcession: f.concession, feeDetailsSiblingConcession: f.sibling, feeDetailsTotal: feeTotal(f), feeDetailsAmountPaid: f.paid,
				printSectionOneIssueDate: dateText(TODAY), printSectionTwoIssueDate: dateText(TODAY), printSectionOneDueDate: due, printSectionTwoDueDate: due
			};
		}));
	};
	[["students", "Students", "Student Attendance: "], ["staff", "Staff", "Staff Attendance: "], ["periods", "Periods", "Periods Attendance: "], ["times", "Times", "Entry Exit Times: "]].forEach(function (a) {
		on["attendance" + a[1] + "Print"] = function (q) {
			var table = attendanceTable(a[0], q, true);
			return table ? printTable("attendance-list", a[2] + (a[0] === "periods" ? q.day + " " : "") + monthYear(q), table.tableHeader, table.tableBody) : "";
		};
	});
	on.payrollPrint = function (q) {
		return printTable("print-list", "Payroll: " + monthYear(q), head(["ID", "Name", "Role", "Gender", "Year", "Month", "Total Salary", "Balance", "Paid"]), pickPayroll(q).map(function (p) { return "<tr>" + payrollCells(p) + "</tr>"; }).join(""));
	};
	on.staffPrint = function (q) {
		return printTable("print-list", "Staff List", head(["ID", "Name", "Role", "Salary", "Gender"]), body(pickStaff(q).map(function (t) { return [t.id, t.name, t.role, t.salary, t.gender]; })));
	};
	on.timeTablePrint = on.timeTableAbsentPrint = function (q) {
		return printTable("table-print", q.heading.trim(), q.tableHeader, q.tableBody);
	};
	["Termwise", "Weekly"].forEach(function (method) {
		on["printStudyScheme" + method + "View"] = function (q) {
			return printPage("table-print", function (doc) {
				doc.title = method + " Study Scheme: Class " + className(q.class_id);
				$(doc).find("#printDivHeader h1").text(doc.title);
				$(doc).find("#timeTablePrintTable").html(schemeTable(method.toLowerCase(), q.class_id));
			});
		};
	});
	on.dateSheetPrint = function (q) {
		var table = dateSheetTable(q.term, q.by);
		return table ? printTable("table-print", "Date Sheet: Term " + q.term, table.tableHeader, table.tableBody) : "";
	};
	function resultTitle(q) {
		return "Class " + className(q["class"]) + (q.by === "sections" ? " " + sectionName(q.section) : "") + (q.term ? ", Term " + q.term : "") + ", " + q.year;
	}
	on.resultsTermPrint = function (q) {
		var table = termTable(q);
		return table ? printTable("table-print", "Results: " + resultTitle(q), table.tableHeader, table.tableBody) : "";
	};
	on.resultsFinalPrint = function (q) {
		var table = finalTable(q);
		return table ? printTable("table-print", "Final Results: " + resultTitle(q), table.tableHeader, table.tableBody) : "";
	};
	// A mark sheet for each student: one row per subject, or per term for the final one.
	function markSheets(q, sheet, max, prefix, labels, rows) {
		return sheet.rows.map(function (row, i) {
			var s = sheet.students[i], first = q.term ? readDate(db.session.terms[q.term - 1][0]) : null, last = q.term ? readDate(db.session.terms[q.term - 1][1]) : null;
			var days = db.attendance.students.filter(function (r) {
				var date = new Date(r.year, r.month - 1, 1);
				return r.who === s.id && (!first || (date >= new Date(first.getFullYear(), first.getMonth(), 1) && date <= last));
			}).reduce(function (all, r) { return all.concat(r.days); }, []);
			var out = {
				picture: picture(s), schoolName: db.school.name, schoolDetails: db.school.address + " | " + db.school.phone, studentDetailsID: s.reg, studentDetailsRegistrationNumber: s.reg, studentDetailsName: s.name, studentDetailsFather: father(s).name,
				studentDetailsClass: className(q["class"]), studentDetailsSection: sectionName(s.section), studentDetailsYear: q.year, studentDetailsTerm: q.term || "",
				printSectionResultTotalTotal: sum(max), printSectionResultTotalMarks: row.total, printSectionResultTotalPercent: row.percent,
				printSectionFooterPositionValue: row.place || "-", printSectionFooterAttendanceValue: percent(days) ? percent(days) + "%" : "-", printSectionFooterRemarksValue: num(row.percent) >= num(db.session.pass) ? "Pass" : "Fail", hide: []
			};
			for (var n = 1; n <= rows; n++) {
				var id = prefix + n;
				if (n > labels.length) {
					out.hide.push(id);
					continue;
				}
				out[id + (q.term ? "Subject" : "Term")] = labels[n - 1];
				out[id + "Total"] = max[n - 1];
				out[id + "Marks"] = row.marks[n - 1];
				out[id + "Percent"] = max[n - 1] ? (row.marks[n - 1] / max[n - 1] * 100).toFixed(2) : "";
			}
			return out;
		});
	}
	on.resultsTermPrintDMC = function (q) {
		var sheet = termSheet(q);
		return sheet ? printSheets("result_sheet", "result_sheet_inner", "Mark Sheets: " + resultTitle(q), markSheets(q, sheet, sheet.max, "printSectionResultSubject", sheet.names, 9)) : "";
	};
	on.resultsFinalPrintDMC = function (q) {
		var sheet = finalSheet(q);
		return sheet ? printSheets("result_sheet_final", "result_sheet_final_inner", "Final Mark Sheets: " + resultTitle(q), markSheets(q, sheet, sheet.weighted, "printSectionResultTerm", sheet.max.map(function (m, i) { return "Term " + (i + 1); }), 6)) : "";
	};

	/* ---------------- Spreadsheets ---------------- */

	// Each table's columns, and how to take a row back in. put() answers false for a row it can't use.
	function dayColumns(row) {
		var out = [];
		for (var i = 0; i < 31; i++) out.push(row && row.days[i] || "");
		return out;
	}
	var DAY_NAMES = dayColumns().map(function (d, i) { return "Day " + (i + 1); });
	function putAttendance(kind) {
		return function (r) {
			var row = byId(db.attendance[kind], r.ID);
			if (!row) return false;
			row.days = row.days.map(function (old, i) {
				var mark = String(r["Day " + (i + 1)] || "").trim().toUpperCase().charAt(0);
				return MARKS[mark] ? mark : old;
			});
		};
	}
	function idByName(names, value) {
		var id = names.indexOf(String(value).trim());
		return id > 0 ? id : 0;
	}
	var sheets = {
		Students: {
			columns: ["ID", "Reg. No.", "Name", "Father", "Class", "Section", "Gender", "Date Of Birth", "Phone Number", "Email", "Address", "Fee Concession", "Admission Date"],
			rows: function () {
				return db.students.map(function (s) { return [s.id, s.reg, s.name, father(s).name, className(s.class), sectionName(s.section), s.gender, s.born, s.phone, s.email, s.address, s.concession, s.admitted]; });
			},
			put: function (r) {
				var c = r.Class === "Left" ? LEFT : idByName(CLASSES, r.Class), section = "ABCDE".indexOf(r.Section) + 1;
				if (!r["Reg. No."] || !r.Name || !r.Father || !c || !section || !/^(Male|Female)$/.test(r.Gender)) return false;
				var s = byId(db.students, r.ID) || db.students.filter(function (s) { return s.reg === r["Reg. No."]; })[0];
				if (regTaken({ registration_number: r["Reg. No."] }, s && s.id)) return false;
				if (!s) db.students.push(s = { id: nextId(db.students), picture: "", mother: null, guardian: null, left: "", leftClass: null, admittedClass: c });
				if (father(s).name !== r.Father) {
					var f = db.fathers.filter(function (f) { return f.name === r.Father; })[0];
					if (!f) db.fathers.push(f = { id: nextId(db.fathers), name: r.Father });
					s.father = f.id;
				}
				$.extend(s, { reg: r["Reg. No."], name: r.Name, class: c, section: section, gender: r.Gender, born: r["Date Of Birth"] || "", phone: r["Phone Number"] || "", email: r.Email || "", address: r.Address || "", concession: num(r["Fee Concession"]), admitted: r["Admission Date"] || "" });
			}
		},
		Staff: {
			columns: ["ID", "Name", "Role", "Salary", "Gender", "Qualification", "Field", "Subjects"],
			rows: function () {
				return db.staff.map(function (t) { return [t.id, t.name, t.role, t.salary, t.gender, t.qualification, t.field, t.subjects.map(subjectName).join(", ")]; });
			},
			put: function (r) {
				var role = String(r.Role).toLowerCase(), gender = String(r.Gender).toLowerCase();
				if (!r.Name || !/^(teacher|other)$/.test(role) || !/^(male|female)$/.test(gender)) return false;
				var t = byId(db.staff, r.ID);
				if (!t) db.staff.push(t = { id: nextId(db.staff), phone: "", email: "" });
				var subjects = String(r.Subjects || "").split(",").map(function (n) { return db.subjects.indexOf(n.trim()) + 1; }).filter(Boolean).slice(0, 8);
				$.extend(t, { name: r.Name, role: role, salary: num(r.Salary), gender: gender, qualification: r.Qualification || "", field: r.Field || "", subjects: role === "teacher" ? subjects : [] });
			}
		},
		Fees: {
			columns: ["ID", "Student ID", "Name", "Year", "Month"].concat(FEES, ["Balance", "Concession", "Sibling Concession", "Total", "Paid"]),
			rows: function () {
				return db.fees.map(function (f) {
					return [f.id, f.student, byId(db.students, f.student).name, f.year, f.month].concat(FEES.map(function (k) { return num(f[k]); }), [f.balance, f.concession, f.sibling, feeTotal(f), f.paid]);
				});
			},
			put: function (r) {
				var f = byId(db.fees, r.ID), s = byId(db.students, r["Student ID"]);
				if (!s || !(r.Month >= 1 && r.Month <= 12) || !num(r.Year)) return false;
				if (!f) db.fees.push(f = newFee(s, +r.Year, +r.Month));
				FEES.forEach(function (k) { f[k] = num(r[k]); });
				f.balance = num(r.Balance);
				f.concession = num(r.Concession);
				f.sibling = num(r["Sibling Concession"]);
				f.paid = num(r.Paid);
			}
		},
		Attendances: {
			columns: ["ID", "Student ID", "Name", "Year", "Month"].concat(DAY_NAMES),
			rows: function () {
				return db.attendance.students.map(function (r) { return [r.id, r.who, byId(db.students, r.who).name, r.year, r.month].concat(dayColumns(r)); });
			},
			put: putAttendance("students")
		},
		Attendances_Staff: {
			columns: ["ID", "Staff ID", "Name", "Year", "Month"].concat(DAY_NAMES),
			rows: function () {
				return db.attendance.staff.map(function (r) { return [r.id, r.who, byId(db.staff, r.who).name, r.year, r.month].concat(dayColumns(r)); });
			},
			put: putAttendance("staff")
		},
		Payrolls: {
			columns: ["ID", "Staff ID", "Name", "Year", "Month", "Balance", "Salary", "Bonus", "Overtime", "Total", "Paid"],
			rows: function () {
				return db.payroll.map(function (p) { return [p.id, p.staff, byId(db.staff, p.staff).name, p.year, p.month, p.balance, p.salary, p.bonus, p.overtime, payTotal(p), p.paid]; });
			},
			put: function (r) {
				var p = byId(db.payroll, r.ID), t = byId(db.staff, r["Staff ID"]);
				if (!t || !(r.Month >= 1 && r.Month <= 12) || !num(r.Year)) return false;
				if (!p) db.payroll.push(p = { id: nextId(db.payroll), staff: t.id, year: +r.Year, month: +r.Month });
				$.extend(p, { balance: num(r.Balance), salary: num(r.Salary), bonus: num(r.Bonus), overtime: num(r.Overtime), paid: num(r.Paid) });
			}
		},
		Results: {
			columns: ["Year", "Term", "Class", "Student ID", "Name", "Subject", "Maximum", "Marks"],
			rows: function () {
				var out = [];
				$.each(db.results, function (key, result) {
					var at = key.split("_"), names = subjectsOf(at[2]).map(subjectName).concat(result.extra || []);
					$.each(result.marks, function (id, marks) {
						names.forEach(function (name, i) { out.push([+at[0], +at[1], className(at[2]), +id, byId(db.students, id).name, name, num(result.max[i]), num(marks[i])]); });
					});
				});
				return out;
			},
			put: function (r) {
				var c = idByName(CLASSES, r.Class), key = r.Year + "_" + r.Term + "_" + c, i = subjectsOf(c).map(subjectName).indexOf(r.Subject);
				if (!c || !byId(db.students, r["Student ID"]) || !(r.Term >= 1 && r.Term <= db.session.terms.length) || !num(r.Year)) return false;
				var result = db.results[key] || (db.results[key] = { max: subjectsOf(c).map(function () { return 100; }), marks: {} });
				if (i === -1 && r.Subject === result.extra) i = subjectsOf(c).length;
				if (i === -1 || num(r.Marks) < 0 || num(r.Marks) > num(r.Maximum)) return false;
				var marks = result.marks[r["Student ID"]] || (result.marks[r["Student ID"]] = result.max.map(function () { return 0; }));
				result.max[i] = num(r.Maximum);
				marks[i] = num(r.Marks);
			}
		},
		Results_Final: {
			columns: ["Year", "Class", "Student ID", "Name", "Term 1", "Term 2", "Term 3", "Term 4", "Term 5", "Term 6"],
			rows: function () {
				var out = [];
				$.each(db.finals, function (key, final) {
					$.each(final.marks, function (id, marks) { out.push([+key.split("_")[0], className(key.split("_")[1]), +id, byId(db.students, id).name].concat(marks)); });
				});
				return out;
			},
			put: function (r) {
				var final = db.finals[r.Year + "_" + idByName(CLASSES, r.Class)];
				if (!final || !byId(db.students, r["Student ID"])) return false;
				final.marks[r["Student ID"]] = final.max.map(function (m, i) { return num(r["Term " + (i + 1)]); });
			}
		},
		Entry_Exit_Machine: {
			columns: ["ID", "Reg. No.", "Name", "Class", "Section"],
			rows: function () {
				return active().map(function (s) { return [s.id, s.reg, s.name, className(s.class), sectionName(s.section)]; });
			}
		},
		Periods_Machine: {
			columns: ["Class", "Section", "Day", "Period", "Subject", "Teacher ID", "Teacher"],
			rows: function () {
				var out = [], days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
				db.timeTable.forEach(function (row) {
					row.slots.forEach(function (slot, i) {
						if (slot) out.push([className(row.class), row.section ? sectionName(row.section) : "All", days[row.day], i + 1, subjectName(slot[0]), slot[1], (byId(db.staff, slot[1]) || {}).name]);
					});
				});
				return out;
			}
		}
	};
	function download(name) {
		var url = URL.createObjectURL(window.demoSheets.write([sheets[name].columns].concat(sheets[name].rows())));
		var a = $("<a>").attr({ href: url, download: "SchoolNexus " + name.replace(/_/g, " ") + ".xlsx" }).appendTo(document.body);
		a[0].click();
		a.remove();
		setTimeout(function () { URL.revokeObjectURL(url); }, 1e4);
		$("#loadingScreen").stop(true, true).fadeOut(200);
		toast("The file is in your downloads.");
		return DONE;
	}
	on.exportTable = function (q) { return download(q.table); };
	on.exportEntryExitMachine = function () { return download("Entry_Exit_Machine"); };
	on.exportPeriodsMachine = function () { return download("Periods_Machine"); };
	on.importTable = function (q, answer) {
		var sheet = sheets[q.table];
		window.demoSheets.read(q.data).then(function (rows) {
			var names = (rows.shift() || []).map(String), good = 0, bad = 0;
			if (sheet.columns.some(function (c) { return names.indexOf(c) === -1; })) return answer("File!");
			rows.forEach(function (values) {
				var row = {};
				names.forEach(function (name, i) { row[name] = values[i] == null ? "" : typeof values[i] === "string" ? values[i].trim() : values[i]; });
				if (sheet.put(row) === false) bad++;
				else good++;
			});
			if (!good) return answer("No Rows!");
			log("Add", "Database");
			save();
			redraw(Object.keys(draw));
			answer({ Success: good, Fail: bad });
		}).catch(function () { answer("File!"); });
		return DONE;
	};

	/* ---------------- Standing in for the server ---------------- */

	function readRequest(data) {
		if (typeof data !== "string") return $.extend({}, data);
		var out = {};
		data.split("&").forEach(function (pair) {
			var at = pair.indexOf("=");
			out[decodeURIComponent(pair.slice(0, at).replace(/\+/g, " "))] = decodeURIComponent(pair.slice(at + 1).replace(/\+/g, " "));
		});
		return out;
	}
	$.get = $.post = function (url, data, callback) {
		var q = readRequest(data), answer = callback || $.noop;
		var run = function () {
			var result = on[q.request](q, answer);
			if (result !== DONE) answer(result);
		};
		// Print windows can't wait, see above. The rest takes a moment, as it did.
		if (/print/i.test(q.request)) run();
		else setTimeout(run, 60);
	};

	load();

	$(document).ready(function () {
		$("#homeUsername, #userArea").text(USER);
		$("#demoReset").click(function () {
			try {
				sessionStorage.removeItem(STORE);
				sessionStorage.removeItem(BACKUP);
			} catch (e) { /* Nothing was kept. */ }
			location.reload();
		});
		// main.js opens the section on this same click. It has to be there to be opened.
		$("#sideBarList").on("click", ".list-item", function () { drawOpen(); });
		Object.keys(draw).forEach(function (name) { stale[name] = true; });
		// main.js switches tabs in the middle of a click on a link, so note which link it was before that.
		document.addEventListener("click", function (e) {
			var link = e.target.closest && e.target.closest('a[id*="Link["]'), m = link && /^(\w+(?:Details|Edit))Link\[(.*)\]$/.exec(link.id);
			if (m) {
				picked[m[1]] = m[2];
				fresh[m[1]] = true;
			}
		}, true);
		$(".tab-button").click(function () { showPicked(this.id.replace("Button", "")); });
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) $.fx.off = true;

		// After main.js has set up its handlers.
		setTimeout(drawOpen, 0);
	});
})();
