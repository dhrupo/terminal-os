import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const BLOCKING_IMPACTS = [ 'serious', 'critical' ];

async function findBlockingViolations( page: Page, include?: string ) {
	await page.evaluate( () => document.fonts.ready );
	// Wait out fade-ins only; the blinking cursors loop forever.
	await page.evaluate( () =>
		Promise.all(
			document
				.getAnimations()
				.filter( ( animation ) => animation.effect?.getComputedTiming().iterations !== Infinity )
				.map( ( animation ) => animation.finished )
		)
	);
	const builder = new AxeBuilder( { page } );
	if ( include ) {
		builder.include( include );
	}
	const { violations } = await builder.analyze();
	return violations
		.filter( ( violation ) => BLOCKING_IMPACTS.includes( violation.impact ?? '' ) )
		.map( ( violation ) => ( {
			rule: violation.id,
			impact: violation.impact,
			targets: violation.nodes.map( ( node ) => node.target.join( ' ' ) ),
		} ) );
}

for ( const colorScheme of [ 'light', 'dark' ] as const ) {
	test.describe( `accessibility, ${ colorScheme } theme`, () => {
		test.use( { colorScheme, reducedMotion: 'reduce' } );

		test( 'home page has no serious or critical axe violations', async ( { page } ) => {
			await page.goto( '/' );

			expect( await findBlockingViolations( page ) ).toEqual( [] );
		} );

		test( 'open command palette has no serious or critical axe violations', async ( { page } ) => {
			await page.goto( '/' );
			await page.keyboard.press( 'ControlOrMeta+k' );
			await expect( page.getByRole( 'dialog', { name: 'Command palette' } ) ).toBeVisible();

			expect( await findBlockingViolations( page, '#palette' ) ).toEqual( [] );
		} );

		test( 'open shortcut cheatsheet has no serious or critical axe violations', async ( { page } ) => {
			await page.goto( '/' );
			await page.keyboard.press( '?' );
			await expect( page.getByRole( 'dialog', { name: 'Keyboard shortcuts' } ) ).toBeVisible();

			expect( await findBlockingViolations( page, '#cheatsheet' ) ).toEqual( [] );
		} );
	} );
}

// axe cannot measure gradient text, so pin the PLAY gradient to the light theme's AA colours.
test.describe( 'PLAY link, light theme', () => {
	test.use( { colorScheme: 'light' } );

	test( 'PLAY gradient uses the light theme colours, not the dark ones', async ( { page } ) => {
		await page.goto( '/' );
		const play = page.getByRole( 'link', { name: '▶ PLAY', exact: true } );

		await expect( play ).toHaveCSS( 'background-image', /rgb\(25, 110, 47\)/ );
		await expect( play ).not.toHaveCSS( 'background-image', /rgb\(86, 211, 100\)/ );
	} );
} );

test.describe( 'without JavaScript', () => {
	test.use( { javaScriptEnabled: false } );

	test( 'page still gets the dark theme colours', async ( { page } ) => {
		await page.goto( '/' );

		await expect( page.locator( 'body' ) ).toHaveCSS( 'background-color', 'rgb(13, 17, 23)' );
		await expect( page.locator( 'body' ) ).toHaveCSS( 'color', 'rgb(201, 209, 217)' );
	} );
} );
