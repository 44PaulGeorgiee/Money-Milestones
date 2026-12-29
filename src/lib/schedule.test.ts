import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DAYS_OF_MONTH,
  dueDateFor,
  easterSunday,
  firstDayOnOrAfter,
  isPhHoliday,
  nextNominal,
  normalizeDays,
  nthOccurrence,
  upcomingDates,
  workingDayOnOrBefore,
} from "./schedule.ts";

test("days of the month: 15th and 30th, with the 30th clamped in February", () => {
  assert.deepEqual(normalizeDays([30, 15, 15, 0, 32, 2.5]), [15, 30]);
  assert.equal(firstDayOnOrAfter("2027-01-10", [15, 30]), "2027-01-15");
  assert.equal(firstDayOnOrAfter("2027-01-16", [15, 30]), "2027-01-30");
  assert.equal(firstDayOnOrAfter("2027-01-31", [15, 30]), "2027-02-15");
  assert.equal(nextNominal("2027-01-30", DAYS_OF_MONTH, [15, 30]), "2027-02-15");
  assert.equal(nextNominal("2027-02-15", DAYS_OF_MONTH, [15, 30]), "2027-02-28");
  assert.equal(nextNominal("2028-02-15", DAYS_OF_MONTH, [15, 30]), "2028-02-29", "leap year");
  assert.equal(nextNominal("2027-02-28", DAYS_OF_MONTH, [15, 30]), "2027-03-15");
  assert.equal(nextNominal("2027-12-30", DAYS_OF_MONTH, [15, 30]), "2028-01-15");
});

test("classic frequencies keep their behaviour", () => {
  assert.equal(nextNominal("2027-01-15", "Weekly"), "2027-01-22");
  assert.equal(nextNominal("2027-01-15", "Biweekly"), "2027-01-29");
  assert.equal(nextNominal("2027-01-31", "Monthly"), "2027-02-28");
  assert.equal(nextNominal("2027-01-15", "Quarterly"), "2027-04-15");
  assert.equal(nextNominal("2027-01-15", "Yearly"), "2028-01-15");
  assert.equal(nextNominal("2027-01-15", "Once"), "2027-01-15");
});

test("PH holidays: fixed, Holy Week and National Heroes Day", () => {
  assert.equal(easterSunday(2027), "2027-03-28");
  assert.equal(easterSunday(2026), "2026-04-05");
  for (const d of ["2027-01-01", "2027-03-25", "2027-03-26", "2027-03-27", "2027-06-12", "2027-08-30", "2027-11-30", "2027-12-25", "2027-12-30"]) {
    assert.equal(isPhHoliday(d), true, d);
  }
  assert.equal(isPhHoliday("2027-08-23"), false, "not the last Monday of August");
  assert.equal(isPhHoliday("2027-01-15"), false);
});

test("pay early: weekends and holidays move to the working day before", () => {
  assert.equal(workingDayOnOrBefore("2027-01-15"), "2027-01-15", "a Friday stays");
  assert.equal(workingDayOnOrBefore("2027-01-30"), "2027-01-29", "Saturday → Friday");
  assert.equal(workingDayOnOrBefore("2027-05-30"), "2027-05-28", "Sunday → Friday");
  // Dec 30 2027 (Rizal Day, Thursday) → Dec 29; Nov 30 2027 (Bonifacio Day, Tuesday) → Nov 29.
  assert.equal(workingDayOnOrBefore("2027-12-30"), "2027-12-29");
  assert.equal(workingDayOnOrBefore("2027-11-30"), "2027-11-29");
  // Holy Week 2027: Mar 25–27 + Sunday 28 → Wednesday Mar 24.
  assert.equal(workingDayOnOrBefore("2027-03-28"), "2027-03-24");
  assert.equal(dueDateFor("2027-01-30", false), "2027-01-30");
});

test("runs until: N payments and end date", () => {
  assert.equal(nthOccurrence("2027-01-15", DAYS_OF_MONTH, [15, 30], 1), "2027-01-15");
  assert.equal(nthOccurrence("2027-01-15", DAYS_OF_MONTH, [15, 30], 4), "2027-02-28");
  assert.equal(nthOccurrence("2027-01-15", "Monthly", null, 12), "2027-12-15");
  assert.deepEqual(
    upcomingDates("2027-01-15", { frequency: DAYS_OF_MONTH, days: [15, 30], payEarly: true, endDate: "2027-02-28" }, 10),
    ["2027-01-15", "2027-01-29", "2027-02-15", "2027-02-26"],
  );
  assert.deepEqual(upcomingDates("2027-01-15", { frequency: "Once", payEarly: false }, 5), ["2027-01-15"]);
});
