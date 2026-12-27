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

test.describe( 'home page sections', () => {
	test( 'hero shows the name and the call-to-action links', async ( { page } ) => {
		await page.goto( '/' );

		const hero = page.locator( 'section#home' );
		await expect( hero.getByRole( 'heading', { level: 1 } ) ).toHaveText( 'Niluthpal Purkayastha' );
		await expect( hero.getByRole( 'link', { name: 'cv', exact: true } ) ).toHaveAttribute( 'href', '/cv/' );
		await expect( hero.getByRole( 'link', { name: 'github', exact: true } ) ).toHaveAttribute( 'href', 'https://github.com/dhrupo' );
		await expect( hero.getByRole( 'link', { name: 'linkedin', exact: true } ) ).toHaveAttribute( 'href', 'https://linkedin.com/in/niluthpal-purkayastha' );
		await expect( hero.getByRole( 'button', { name: 'email' } ) ).toHaveAttribute( 'data-copy', 'dhrupo@gmail.com' );
	} );

	test( 'about shows the bio, experience and skills headings', async ( { page } ) => {
		await page.goto( '/' );

		const about = page.locator( 'section#about' );
		await expect( about.getByRole( 'heading', { level: 2 } ) ).toHaveText( '~ cat about.md' );
		await expect( about.getByRole( 'heading', { level: 3 } ) ).toHaveText( [ '~ ls ./experience/', '~ cat skills.json' ] );
		await expect( about ).toContainText( 'Fluent Forms' );
		await expect( about.locator( '.timeline li' ) ).toHaveCount( 2 );
		await expect( about.locator( '.skill-group' ) ).toHaveCount( 4 );
	} );

	test( 'work links both products', async ( { page } ) => {
		await page.goto( '/' );

		const work = page.locator( 'section#work' );
		await expect( work.getByRole( 'heading', { level: 2 } ) ).toHaveText( '~ ls ./work/' );
		await expect( work.getByRole( 'link', { name: 'Fluent Forms' } ) ).toHaveAttribute( 'href', 'https://wordpress.org/plugins/fluentform/' );
		await expect( work.getByRole( 'link', { name: 'Fluent Player' } ) ).toHaveAttribute( 'href', 'https://fluentplayer.com' );
	} );

	test( 'projects link all ten repos', async ( { page } ) => {
		await page.goto( '/' );

		const projects = page.locator( 'section#projects' );
		await expect( projects.getByRole( 'heading', { level: 2 } ) ).toHaveText( '~ ls ./projects/' );
		const hrefs = await projects.getByRole( 'link' ).evaluateAll( ( links ) => links.map( ( link ) => link.getAttribute( 'href' ) ) );
		expect( hrefs ).toEqual( [
			'https://github.com/dhrupo/mincut-context',
			'https://github.com/dhrupo/codex-map',
			'https://github.com/dhrupo/codex-claude-bridge',
			'https://github.com/dhrupo/codex-review',
			'https://github.com/dhrupo/workmem',
			'https://github.com/dhrupo/notifix',
			'https://github.com/dhrupo/growth-insights',
			'https://github.com/dhrupo/local-chat',
			'https://github.com/dhrupo/fluent-noc',
			'https://github.com/dhrupo/fluentform-calculation-captcha',
		] );
	} );

	test( 'contact lists email, profiles and location', async ( { page } ) => {
		await page.goto( '/' );

		const contact = page.locator( 'section#contact' );
		await expect( contact.getByRole( 'heading', { level: 2 } ) ).toHaveText( '~ cat contact.txt' );
		await expect( contact.getByRole( 'button', { name: 'dhrupo@gmail.com' } ) ).toHaveAttribute( 'data-copy', 'dhrupo@gmail.com' );
		await expect( contact.getByRole( 'link', { name: 'github.com/dhrupo' } ) ).toHaveAttribute( 'href', 'https://github.com/dhrupo' );
		await expect( contact.getByRole( 'link', { name: 'linkedin.com/in/niluthpal-purkayastha' } ) ).toHaveAttribute( 'href', 'https://linkedin.com/in/niluthpal-purkayastha' );
		await expect( contact.getByRole( 'link', { name: 'profiles.wordpress.org/dhrupo' } ) ).toHaveAttribute( 'href', 'https://profiles.wordpress.org/dhrupo/' );
		await expect( contact ).toContainText( 'Sylhet, Bangladesh' );
	} );

	test( 'the Home page opens in the editor with every block valid', async ( { page } ) => {
		await page.goto( '/wp-login.php' );
		await page.getByLabel( 'Username or Email Address' ).fill( 'admin' );
		await page.getByLabel( 'Password', { exact: true } ).fill( 'password' );
		await page.getByRole( 'button', { name: 'Log In' } ).click();
		await expect( page ).toHaveURL( /wp-admin/ );

		const homeId = await page.evaluate( async () => {
			const response = await fetch( '/wp-json/wp/v2/pages?slug=home&_fields=id', {
				headers: { 'X-WP-Nonce': ( window as any ).wpApiSettings?.nonce ?? '' },
			} );
			const pages = await response.json();
			return pages[ 0 ]?.id;
		} );
		expect( homeId ).toBeTruthy();

		await page.goto( `/wp-admin/post.php?post=${ homeId }&action=edit` );
		await page.waitForFunction( () => ( window as any ).wp?.data?.select( 'core/block-editor' )?.getBlockCount() > 0 );
		const invalidBlocks = await page.evaluate( () => {
			const collectInvalid = ( blocks: any[] ): string[] =>
				blocks.flatMap( ( block ) => [ ...( block.isValid ? [] : [ block.name ] ), ...collectInvalid( block.innerBlocks ) ] );
			return collectInvalid( ( window as any ).wp.data.select( 'core/block-editor' ).getBlocks() );
		} );
		expect( invalidBlocks ).toEqual( [] );
	} );
} );
