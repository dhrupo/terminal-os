import { test, expect, type Locator, type Page } from '@playwright/test';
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

// Puts a focusable span just before the box, so one Tab press lands on the box's first tab stop.
async function focusJustBefore( page: Page, target: Locator, boxSelector: string ) {
	await target.evaluate( ( element, selector ) => {
		const before = document.createElement( 'span' );
		before.tabIndex = 0;
		before.id = 'tab-start';
		element.closest( selector )!.before( before );
	}, boxSelector );
	await page.locator( '#tab-start' ).focus();
}

// The code box's pre hides overflow, so any ring side drawn past its inner edge is cut off.
function findRingSidesClippedByPre( element: HTMLElement ) {
	const style = getComputedStyle( element );
	const reach = parseFloat( style.outlineOffset ) + parseFloat( style.outlineWidth );
	const ring = element.getBoundingClientRect();
	const pre = element.closest( 'pre' )!;
	const preStyle = getComputedStyle( pre );
	const box = pre.getBoundingClientRect();
	const clipped: string[] = [];
	if ( ring.top - reach < box.top + parseFloat( preStyle.borderTopWidth ) ) {
		clipped.push( 'top' );
	}
	if ( ring.left - reach < box.left + parseFloat( preStyle.borderLeftWidth ) ) {
		clipped.push( 'left' );
	}
	if ( ring.right + reach > box.right - parseFloat( preStyle.borderRightWidth ) ) {
		clipped.push( 'right' );
	}
	if ( ring.bottom + reach > box.bottom - parseFloat( preStyle.borderBottomWidth ) ) {
		clipped.push( 'bottom' );
	}
	return clipped;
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

		for ( const path of [ '/blog/', '/blog/e2e-single-post/', '/blog/e2e-code-post/', '/?s=e2e-no-post-matches-this', '/e2e-no-such-page/' ] ) {
			test( `${ path } has no serious or critical axe violations`, async ( { page } ) => {
				await page.goto( path );
				await expect( page.getByRole( 'main' ).getByRole( 'heading', { level: 1 } ) ).toBeVisible();

				expect( await findBlockingViolations( page ) ).toEqual( [] );
			} );
		}

		test( 'on a 375px phone the code post has no serious or critical axe violations', async ( { page } ) => {
			await page.setViewportSize( { width: 375, height: 812 } );
			await page.goto( '/blog/e2e-code-post/' );
			await expect( page.getByRole( 'main' ).getByRole( 'heading', { level: 1 } ) ).toBeVisible();

			expect( await findBlockingViolations( page ) ).toEqual( [] );
		} );
	} );
}

test.describe( '/blog/ by keyboard', () => {
	test( 'Tab reaches each post card link in order, with a visible focus ring', async ( { page } ) => {
		await page.goto( '/blog/' );
		const cardLinks = page.getByRole( 'main' ).locator( '.note h2 a' );
		await expect( cardLinks ).toHaveCount( 10 );
		const expectedTitles = await cardLinks.allTextContents();

		await focusJustBefore( page, cardLinks.first(), 'ul' );

		for ( const title of expectedTitles ) {
			await page.keyboard.press( 'Tab' );
			const focused = page.locator( ':focus' );
			await expect( focused ).toHaveText( title );
			await expect( focused ).not.toHaveCSS( 'outline-style', 'none' );
		}
	} );
} );

test.describe( 'code post by keyboard', () => {
	test( 'Tab reaches the code box, shows the site focus ring, and the arrow key scrolls the long line', async ( { page } ) => {
		await page.goto( '/blog/e2e-code-post/' );
		const code = page.locator( 'main pre.wp-block-code code' );
		await focusJustBefore( page, code, 'pre' );

		await page.keyboard.press( 'Tab' );

		await expect( code ).toBeFocused();
		await expect( code ).toHaveCSS( 'outline-style', 'solid' );
		expect( await code.evaluate( findRingSidesClippedByPre ) ).toEqual( [] );
		await page.keyboard.press( 'ArrowRight' );
		await expect.poll( () => code.evaluate( ( element ) => element.scrollLeft ) ).toBeGreaterThan( 0 );
	} );

	test( 'Tab reaches the wide table box and shows the site focus ring around it', async ( { page } ) => {
		await page.goto( '/blog/e2e-code-post/' );
		const table = page.locator( 'main figure.wp-block-table' );
		await focusJustBefore( page, table, 'figure' );

		await page.keyboard.press( 'Tab' );

		await expect( table ).toBeFocused();
		await expect( table ).toHaveCSS( 'outline-style', 'solid' );
		await expect( table ).toHaveCSS( 'outline-offset', '2px' );
	} );
} );

test.describe( 'code post for screen readers', () => {
	test( 'the code box window dots stay on screen but are not read aloud', async ( { page } ) => {
		await page.goto( '/blog/e2e-code-post/' );
		const codeBox = page.locator( 'main pre.wp-block-code' );
		await expect( codeBox ).toHaveCount( 1 );

		expect( await codeBox.evaluate( ( element ) => getComputedStyle( element, '::before' ).content ) ).toContain( '● ● ●' );
		expect( await codeBox.ariaSnapshot() ).not.toContain( '●' );
	} );
} );

test.describe( 'code page by keyboard', () => {
	test( 'a page keeps core\'s code box: no extra tab stop on the code', async ( { page } ) => {
		await page.goto( '/e2e-code-page/' );
		const code = page.locator( 'main pre.wp-block-code code' );
		await expect( code ).toHaveCount( 1 );

		await expect( code ).not.toHaveAttribute( 'tabindex' );
	} );
} );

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
