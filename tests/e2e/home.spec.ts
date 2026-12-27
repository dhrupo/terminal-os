import { test, expect } from '@playwright/test';

test.describe( 'home page shell', () => {
	test( 'header shows the brand and the primary nav links', async ( { page } ) => {
		await page.goto( '/' );

		const header = page.getByRole( 'banner' );
		await expect( header.getByRole( 'link', { name: /dhrupo/ } ).first() ).toHaveAttribute( 'href', '/' );

		const nav = page.getByRole( 'navigation', { name: 'Primary' } );
		const expectedLinks: Array< [ string | RegExp, string ] > = [
			[ 'about', '/#about' ],
			[ 'work', '/#work' ],
			[ 'projects', '/#projects' ],
			[ 'notes', '/#notes' ],
			[ 'contact', '/#contact' ],
			[ 'cv', '/cv/' ],
			// The CSS ::before "▶" is part of the accessible name.
			[ /^▶\s*PLAY$/, '/play/' ],
		];
		for ( const [ name, href ] of expectedLinks ) {
			await expect( nav.getByRole( 'link', { name, exact: true } ) ).toHaveAttribute( 'href', href );
		}
	} );

	test( 'skip link targets the main landmark', async ( { page } ) => {
		await page.goto( '/' );

		await expect( page.getByRole( 'link', { name: 'Skip to content' } ) ).toHaveAttribute( 'href', '#main' );
		await expect( page.locator( 'main#main' ) ).toHaveCount( 1 );
	} );

	test( 'footer is the site status ticker', async ( { page } ) => {
		await page.goto( '/' );

		const footer = page.getByRole( 'contentinfo', { name: 'Site status' } );
		await expect( footer ).toContainText( '$' );
		await expect( footer.locator( '[data-ticker]' ) ).toHaveCount( 1 );
	} );

	test( 'text uses self-hosted JetBrains Mono, never Google Fonts', async ( { page } ) => {
		const googleFontRequests: string[] = [];
		page.on( 'request', ( request ) => {
			if ( /fonts\.(googleapis|gstatic)\.com/.test( request.url() ) ) {
				googleFontRequests.push( request.url() );
			}
		} );

		await page.goto( '/' );
		await page.evaluate( () => document.fonts.ready );

		const bodyFont = await page.evaluate( () => getComputedStyle( document.body ).fontFamily );
		expect( bodyFont ).toContain( 'JetBrains Mono' );
		const fontLoaded = await page.evaluate( () => document.fonts.check( '700 14px "JetBrains Mono"' ) );
		expect( fontLoaded ).toBe( true );
		expect( googleFontRequests ).toEqual( [] );
	} );
} );
