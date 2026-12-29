// Steps on the chat page that several of these tests share.
const opener = (page) => page.locator('form [popovertarget=chat-model-menu]');

/** Waits until a model is loaded, and gives its name. */
export async function ready(page, timeout = 120_000) {
  await page.waitForFunction(() => {
    const text = document.querySelector('form [popovertarget=chat-model-menu] .name')?.textContent.trim() ?? '';
    return text && !/^(Loading|Choose)/.test(text);
  }, undefined, { timeout });
  return (await opener(page).innerText()).trim();
}

async function levels(page) {
  const name = await ready(page);
  await opener(page).click();
  await page.locator('#chat-model-menu').getByRole('button', { name, exact: true }).hover();
  await page.waitForTimeout(300);
  return page.getByRole('radiogroup', { name: `Thinking of ${name}` }).getByRole('radio');
}
async function close(page) {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
}

export async function canThink(page) {
  const count = await (await levels(page)).count();
  await close(page);
  return count > 0;
}

/** "Off" is the first choice, the strongest thinking the last. */
export async function think(page, on) {
  const all = await levels(page);
  await (on ? all.last() : all.first()).click();
  await close(page);
}

export async function attach(page, file) {
  const chosen = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add image or sound', exact: true }).click();
  const name = typeof file === 'string' ? file : file.name;
  await page.locator('#add-menu').getByRole('button', { name: /\.(png|jpe?g|webp|gif|bmp)$/i.test(name) ? /^Image/ : /^Sound/ }).click();
  await (await chosen).setFiles(file);
}
