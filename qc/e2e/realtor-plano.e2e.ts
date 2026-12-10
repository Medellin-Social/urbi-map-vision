import { test, expect, type Page } from "@playwright/test";

// Plano en "Editar ficha" (mock): crear o subir foto + casilla "Mostrar este plano".
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC", "base64");

async function abrirEditor(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("medellin-social.user", JSON.stringify({ id: "u-demo", nombre: "QC" }));
    for (const k of ["home_tour_seen", "map_tour_seen", "realtor_bandeja_tour_seen", "realtor_listings_tour_seen", "realtor_tools_tour_seen", "realtor_tour_seen"]) localStorage.setItem(k, "true");
  });
  await page.goto("/realtor/dashboard?section=listings", { waitUntil: "domcontentloaded" });
  const row = page.locator('[data-testid="listing-row"]').filter({ hasText: "Apartamento moderno en El Poblado" });
  await row.getByRole("button", { name: /Editar/ }).first().click();
  await expect(page.getByRole("dialog", { name: "Editar ficha del listing" })).toBeVisible();
}

for (const [nombre, viewport] of [["escritorio", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]] as const) {
  test(`plano: subir foto, mostrar y quitar (${nombre})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await abrirEditor(page);
    const casilla = page.getByRole("checkbox", { name: /Mostrar este plano/ });
    await expect(page.getByRole("button", { name: "Crear plano" })).toBeVisible();
    await expect(casilla).toHaveCount(0);

    await page.getByTestId("plano-foto-input").setInputFiles({ name: "plano.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByAltText("Plano de la propiedad")).toBeVisible();
    await expect(casilla).not.toBeChecked();
    await casilla.check();
    await expect(page.getByText("Se verá en el mapa y en el aviso.")).toBeVisible();
    await casilla.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `/tmp/plano-${nombre}-foto.png` });

    await page.getByRole("button", { name: "Quitar foto" }).click();
    await expect(page.getByRole("button", { name: "Crear plano" })).toBeVisible();

    await page.getByTestId("plano-foto-input").setInputFiles({ name: "plano.pdf", mimeType: "application/pdf", buffer: PNG });
    await expect(page.getByText("El plano debe ser una imagen JPG, PNG o WEBP.")).toBeVisible();

    await page.getByTestId("plano-foto-input").setInputFiles({ name: "plano.png", mimeType: "image/png", buffer: PNG });
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByRole("dialog", { name: "Editar ficha del listing" })).toHaveCount(0);
  });
}
