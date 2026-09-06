import { test, expect } from '@playwright/test';

test.describe('Local Photo Browse', () => {
  test.beforeEach(async ({ page }) => {
    page.on('console', msg => console.log('PAGE LOG:', msg.text()));
    page.on('pageerror', err => console.log('PAGE ERROR:', err.message));

    // Inject auth token
    await page.addInitScript(() => {
      localStorage.setItem('photovault_auth', JSON.stringify({
        accessToken: 'fake-token',
        profile: { name: 'Test User', picture: '' },
        expiresAt: Date.now() + 3600000
      }));
    });

    // Mock Google Drive — folder exists, no remote data
    await page.route('**/drive/v3/files**', async route => {
      const url = route.request().url();
      if (url.includes('google-apps.folder')) {
        await route.fulfill({ json: { files: [{ id: 'mock-folder-id', name: 'PhotoVault' }] } });
      } else if (url.includes('metadata_vault_')) {
        await route.fulfill({ json: { files: [] } });
      } else {
        await route.fulfill({ json: { files: [] } });
      }
    });

    // Mock Google Drive upload
    await page.route('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', async route => {
      await route.fulfill({ json: { id: `mock-file-${Date.now()}` } });
    });
  });

  test('should display full-res image in InspectorModal after local upload completes', async ({ page }) => {
    // Capture console errors to detect the blob read failure
    const consoleErrors = [];
    page.on('console', msg => {
      if (msg.text().includes('Failed to fetch full res') || msg.text().includes('Failed to load high res')) {
        consoleErrors.push(msg.text());
      }
    });

    await page.goto('/');
    await expect(page.getByText('Test User')).toBeVisible();

    const fileInput = page.locator('input[type="file"]').first();

    // Upload a photo
    await fileInput.setInputFiles('e2e/fixtures/test-photo.jpg');

    // Wait for the upload pipeline to complete (skeleton-overlay disappears)
    const photoCard = page.locator('.photo-card').first();
    await expect(photoCard).toBeVisible();
    await expect(photoCard.locator('.skeleton-overlay')).not.toBeVisible({ timeout: 15000 });

    // Now click the photo to open the InspectorModal
    await photoCard.click();

    // The modal should open
    const modal = page.locator('.modal-overlay');
    await expect(modal).toBeVisible();

    // Wait for the image to appear and for any async full-res fetch to settle
    const modalImage = modal.locator('img');
    await expect(modalImage).toBeVisible({ timeout: 10000 });

    // Give async onFetchFullRes time to attempt and either succeed or fail
    await page.waitForTimeout(2000);

    // The image should have loaded (naturalWidth > 0)
    const naturalWidth = await modalImage.evaluate(img => img.naturalWidth);
    expect(naturalWidth).toBeGreaterThan(0);

    // CRITICAL ASSERTION: No errors fetching the local container
    // If this fails, the local blob read path is broken
    expect(consoleErrors).toEqual([]);
  });
});
