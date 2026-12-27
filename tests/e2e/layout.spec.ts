import { test, expect } from '@playwright/test';

const VIEWPORTS = [
	{ width: 1440, height: 900 },
	{ width: 1366, height: 768 },
	{ width: 390, height: 844 },
	{ width: 375, height: 667 },
];

for ( const viewport of VIEWPORTS ) {
	test( `home page has no horizontal scroll at ${ viewport.width }x${ viewport.height }`, async ( { page } ) => {
		await page.setViewportSize( viewport );
		await page.goto( '/' );
		await page.evaluate( () => document.fonts.ready );

		const { scrollWidth, clientWidth } = await page.evaluate( () => ( {
			scrollWidth: document.documentElement.scrollWidth,
			clientWidth: document.documentElement.clientWidth,
		} ) );
		expect( scrollWidth ).toBeLessThanOrEqual( clientWidth );
	} );
}
