// Step 4 of the panel's setup ("Confirm your information"), driven as a
// fictional candidate would (mock2.mjs): the phone number typed and saved;
// every self-identification question skipped ("Skip (I prefer not to say)")
// rather than confirmed, since a pre-filled self-ID answer is not the
// person's; the remaining assumed facts confirmed together; each "one answer
// for every application" question answered No (these people are fictional:
// never terminated, no non-compete, never debarred). Returns what was done
// and what the screen said, for the confusion log.
export async function confirmStep(page, c) {
  const done = { phone: false, skipped: 0, confirmedAll: false, answered: 0, notes: [] };
  const conf = page.getByRole("button", { name: /4\. Confirm your information/ });
  if ((await conf.getAttribute("aria-expanded")) !== "true") await conf.click();
  const sec = page.locator("section", { has: conf });
  await sec.getByRole("button", { name: /^save$/i }).first().waitFor({ timeout: 30000 });
  // The phone: the profile block's third field (full name, email, phone).
  const phone = sec.locator("input").nth(2);
  if (!(await phone.inputValue())) {
    await phone.fill(c.phone);
    await sec.getByRole("button", { name: /^save$/i }).first().click();
    await page.waitForTimeout(1500);
    done.phone = true;
  }
  // Self-identification: skipped, one at a time (the list re-renders).
  for (let k = 0; k < 8; k++) {
    const skip = sec.getByRole("button", { name: /^Skip \(I prefer not to say\)$/ }).first();
    if (!(await skip.count())) break;
    await skip.click();
    await page.waitForTimeout(800);
    done.skipped++;
  }
  const all = sec.getByRole("button", { name: /confirm all/i }).first();
  if (await all.count()) {
    done.notes.push((await all.innerText()).trim());
    await all.click();
    await page.waitForTimeout(2000);
    done.confirmedAll = true;
  }
  // "One answer for every application": No, then that question's own Save answer.
  for (let k = 0; k < 12; k++) {
    const form = sec.locator("form", { has: page.getByRole("button", { name: /^No$/ }) }).first();
    if (!(await form.count())) break;
    const q = (await form.innerText()).split("\n")[0].slice(0, 120);
    const yes = /resume list every employer/i.test(q); // these fictional resumes do list every employer
    await form.getByRole("button", { name: yes ? /^Yes$/ : /^No$/ }).first().click();
    await form.getByRole("button", { name: /^Save answer$/ }).click();
    await page.waitForTimeout(1200);
    done.answered++;
    done.notes.push(`${yes ? "Yes" : "No"}: ${q}`);
  }
  return done;
}

// Step 3 ("Choose your preferences"): the candidate's job titles typed into
// the titles field (Enter after each) and saved with that section's own save.
export async function prefsStep(page, c) {
  const head = page.getByRole("button", { name: /3\. Choose your preferences/ });
  if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
  const sec = page.locator("section", { has: head });
  const tags = sec.getByPlaceholder(/customer success, account manager/);
  await tags.waitFor({ timeout: 30000 });
  for (const t of c.titles) { await tags.fill(t); await tags.press("Enter"); }
  const saves = sec.getByRole("button", { name: /^save/i });
  const n = await saves.count();
  await saves.nth(n - 1).click();
  await page.waitForTimeout(2500);
  return { saveButtons: n, said: (await sec.innerText()).replace(/\s+/g, " ").match(/(saved|could not|error)[^.]{0,80}/i)?.[0] ?? null };
}
