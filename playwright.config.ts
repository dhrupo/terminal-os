import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
	testDir: './tests/e2e',
	globalSetup: './tests/e2e/global-setup.ts',
	fullyParallel: true,
	forbidOnly: !! process.env.CI,
	retries: process.env.CI ? 1 : 0,
	reporter: [ [ 'list' ] ],
	use: {
		baseURL: process.env.WP_BASE_URL || 'http://localhost:8888',
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure',
	},
	projects: [
		{ name: 'seed', testMatch: /seed\.spec\.ts/, workers: 1 },
		{ name: 'auth', testMatch: /auth\.setup\.ts/ },
		{
			name: 'chromium',
			testIgnore: [ /seed\.spec\.ts/, /import\.spec\.ts/ ],
			dependencies: [ 'seed', 'auth' ],
			use: { ...devices[ 'Desktop Chrome' ] },
		},
		{
			name: 'import',
			testMatch: /import\.spec\.ts/,
			workers: 1,
			dependencies: [ 'seed', 'auth' ],
			use: { ...devices[ 'Desktop Chrome' ] },
		},
	],
});
