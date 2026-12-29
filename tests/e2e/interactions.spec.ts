import { test, expect, type Page } from '@playwright/test';

const HERO_NAME = 'Niluthpal Purkayastha';

async function expectTheme( page: Page, theme: 'light' | 'dark' ) {
	await expect( page.locator( 'html' ) ).toHaveAttribute( 'data-theme', theme );
}

test.describe( 'theme', () => {
	test( 'head script applies the saved theme over the OS preference', async ( { page } ) => {
		await page.emulateMedia( { colorScheme: 'dark' } );
		await page.addInitScript( () => localStorage.setItem( 'theme', 'light' ) );
		const themeAtParse: string[] = [];
		await page.exposeFunction( 'recordThemeAtParse', ( theme: string ) => themeAtParse.push( theme ) );
		await page.addInitScript( () => {
			document.addEventListener( 'readystatechange', () => {
				if ( document.readyState === 'interactive' ) {
					( window as any ).recordThemeAtParse( document.documentElement.getAttribute( 'data-theme' ) );
				}
			} );
		} );

		await page.goto( '/' );

		await expect.poll( () => themeAtParse ).toEqual( [ 'light' ] );
	} );

	test( 'with nothing saved, the theme follows the OS preference', async ( { page } ) => {
		await page.emulateMedia( { colorScheme: 'light' } );
		await page.goto( '/' );
		await expectTheme( page, 'light' );

		await page.emulateMedia( { colorScheme: 'dark' } );
		await page.reload();
		await expectTheme( page, 'dark' );
	} );

	test( 'toggle button switches the theme and the choice survives a reload', async ( { page } ) => {
		await page.emulateMedia( { colorScheme: 'dark' } );
		await page.goto( '/' );
		const toggle = page.getByRole( 'button', { name: 'Toggle color theme' } );
		await expect( toggle ).toHaveAttribute( 'aria-pressed', 'true' );

		await toggle.click();

		await expectTheme( page, 'light' );
		await expect( toggle ).toHaveAttribute( 'aria-pressed', 'false' );
		await page.reload();
		await expectTheme( page, 'light' );
	} );

	test( 'T key toggles the theme', async ( { page } ) => {
		await page.emulateMedia( { colorScheme: 'dark' } );
		await page.goto( '/' );

		await page.keyboard.press( 't' );

		await expect( page.locator( 'html' ) ).toHaveAttribute( 'data-theme', 'light' );
	} );
} );

test.describe( 'command palette and cheatsheet', () => {
	test( 'Cmd/Ctrl+K opens the palette and running "cv" goes to /cv/', async ( { page } ) => {
		await page.goto( '/' );
		const palette = page.getByRole( 'dialog', { name: 'Command palette' } );
		await expect( palette ).toBeHidden();

		await page.keyboard.press( 'ControlOrMeta+k' );
		await expect( palette ).toBeVisible();
		await palette.getByRole( 'combobox', { name: 'Command' } ).fill( 'cv' );
		await expect( palette.getByRole( 'option' ).first() ).toContainText( 'cv' );
		await page.keyboard.press( 'Enter' );

		await expect( page ).toHaveURL( /\/cv\/$/ );
	} );

	test( 'running "blog" in the palette scrolls to the blog section', async ( { page } ) => {
		await page.goto( '/' );
		const blogSection = page.locator( 'section#blog' );
		await expect( blogSection ).not.toBeInViewport();

		await page.keyboard.press( 'ControlOrMeta+k' );
		const palette = page.getByRole( 'dialog', { name: 'Command palette' } );
		await palette.getByRole( 'combobox', { name: 'Command' } ).fill( 'blog' );
		await expect( palette.getByRole( 'option' ).first() ).toHaveText( 'navblog' );
		await page.keyboard.press( 'Enter' );

		await expect( palette ).toBeHidden();
		await expect( blogSection ).toBeInViewport();
	} );

	test( 'header button opens the palette and Esc closes it', async ( { page } ) => {
		await page.goto( '/' );
		const palette = page.getByRole( 'dialog', { name: 'Command palette' } );

		const opener = page.getByRole( 'button', { name: 'Open command palette' } );
		await opener.click();
		await expect( palette ).toBeVisible();
		await page.keyboard.press( 'Escape' );

		await expect( palette ).toBeHidden();
		await expect( opener ).toBeFocused();
	} );

	test( '? opens the shortcut cheatsheet and Esc closes it', async ( { page } ) => {
		await page.goto( '/' );
		const cheatsheet = page.getByRole( 'dialog', { name: 'Keyboard shortcuts' } );
		await expect( cheatsheet ).toBeHidden();

		await page.keyboard.press( '?' );
		await expect( cheatsheet ).toBeVisible();
		await expect( cheatsheet ).toContainText( 'toggle theme' );
		await page.keyboard.press( 'Escape' );

		await expect( cheatsheet ).toBeHidden();
	} );

	test( 'typing in the palette never fires the single-key shortcuts', async ( { page } ) => {
		await page.emulateMedia( { colorScheme: 'dark' } );
		await page.goto( '/' );
		await page.keyboard.press( 'ControlOrMeta+k' );
		const input = page.getByRole( 'dialog', { name: 'Command palette' } ).getByRole( 'combobox', { name: 'Command' } );
		await expect( input ).toBeFocused();

		await page.keyboard.type( 'cst' );

		await expect( input ).toHaveValue( 'cst' );
		await expect( page ).toHaveURL( /\/$/ );
		await expect( page.locator( 'html' ) ).toHaveAttribute( 'data-theme', 'dark' );
	} );

	test( 'keys pressed on the focused palette list never fire the single-key shortcuts', async ( { page } ) => {
		await page.emulateMedia( { colorScheme: 'dark' } );
		await page.goto( '/' );
		await page.keyboard.press( 'ControlOrMeta+k' );
		const palette = page.getByRole( 'dialog', { name: 'Command palette' } );
		await expect( palette.getByRole( 'combobox', { name: 'Command' } ) ).toBeFocused();
		await page.keyboard.press( 'Tab' );
		await expect( palette.getByRole( 'listbox', { name: 'Commands' } ) ).toBeFocused();

		await page.keyboard.press( '?' );
		await page.keyboard.press( 't' );
		await page.keyboard.press( 'c' );

		await expect( palette ).toBeVisible();
		await expect( page.locator( 'dialog[open]' ) ).toHaveCount( 1 );
		await expect( page.locator( 'html' ) ).toHaveAttribute( 'data-theme', 'dark' );
		await expect( page ).toHaveURL( /\/$/ );
	} );

	test( 'arrow keys and Enter work on the focused palette list', async ( { page } ) => {
		await page.emulateMedia( { colorScheme: 'dark' } );
		await page.goto( '/' );
		await page.keyboard.press( 'ControlOrMeta+k' );
		const palette = page.getByRole( 'dialog', { name: 'Command palette' } );
		await palette.getByRole( 'combobox', { name: 'Command' } ).fill( 'theme' );
		const options = palette.getByRole( 'option' );
		await expect( options ).toHaveText( [ 'themedark', 'themelight', 'themetoggle' ] );
		await page.keyboard.press( 'Tab' );
		await expect( palette.getByRole( 'listbox', { name: 'Commands' } ) ).toBeFocused();

		await page.keyboard.press( 'ArrowDown' );
		await page.keyboard.press( 'ArrowDown' );
		await page.keyboard.press( 'ArrowUp' );
		await expect( options.nth( 1 ) ).toHaveAttribute( 'aria-selected', 'true' );
		await page.keyboard.press( 'Enter' );

		await expect( palette ).toBeHidden();
		await expect( page.locator( 'html' ) ).toHaveAttribute( 'data-theme', 'light' );
	} );

	test( 'a recently run command that does not match the query is not offered', async ( { page } ) => {
		await page.emulateMedia( { colorScheme: 'light' } );
		await page.goto( '/' );
		const palette = page.getByRole( 'dialog', { name: 'Command palette' } );
		const input = palette.getByRole( 'combobox', { name: 'Command' } );
		await page.keyboard.press( 'ControlOrMeta+k' );
		await input.fill( 'theme dark' );
		await page.keyboard.press( 'Enter' );
		await expectTheme( page, 'dark' );

		await page.keyboard.press( 'ControlOrMeta+k' );
		await input.fill( 'github' );

		await expect( palette.getByRole( 'option' ) ).toHaveText( [ 'copygithub url', 'opengithub' ] );
	} );

	test( 'the palette input points screen readers at the selected command', async ( { page } ) => {
		await page.goto( '/' );
		await page.keyboard.press( 'ControlOrMeta+k' );
		const palette = page.getByRole( 'dialog', { name: 'Command palette' } );
		const input = palette.getByRole( 'combobox', { name: 'Command' } );
		await expect( input ).toBeFocused();
		await expect( input ).toHaveAttribute( 'aria-controls', 'palette-list' );

		await page.keyboard.press( 'ArrowDown' );

		const selectedId = await palette.getByRole( 'option', { selected: true } ).getAttribute( 'id' );
		expect( selectedId ).toBeTruthy();
		await expect( input ).toHaveAttribute( 'aria-activedescendant', selectedId! );
		await expect( palette.getByRole( 'option' ).nth( 1 ) ).toHaveAttribute( 'id', selectedId! );

		await input.fill( 'zzzqqq' );
		await expect( input ).not.toHaveAttribute( 'aria-activedescendant' );
	} );

	test( 'arrowing to the last command keeps it in view', async ( { page } ) => {
		await page.goto( '/' );
		await page.keyboard.press( 'ControlOrMeta+k' );
		const options = page.getByRole( 'dialog', { name: 'Command palette' } ).getByRole( 'option' );
		await expect( options ).toHaveCount( 15 );

		for ( let i = 0; i < 14; i++ ) {
			await page.keyboard.press( 'ArrowDown' );
		}

		await expect( options.last() ).toHaveAttribute( 'aria-selected', 'true' );
		await expect( options.last() ).toBeInViewport( { ratio: 1 } );
	} );

	for ( const colorScheme of [ 'light', 'dark' ] as const ) {
		test( `the selected command has a solid side bar in ${ colorScheme } theme`, async ( { page } ) => {
			await page.emulateMedia( { colorScheme } );
			await page.goto( '/' );
			await page.keyboard.press( 'ControlOrMeta+k' );
			const options = page.getByRole( 'dialog', { name: 'Command palette' } ).getByRole( 'option' );
			const promptColor = await page.evaluate( () => {
				const probe = document.createElement( 'span' );
				probe.style.color = 'var(--prompt)';
				document.body.appendChild( probe );
				const color = getComputedStyle( probe ).color;
				probe.remove();
				return color;
			} );

			await expect( options.first() ).toHaveCSS( 'box-shadow', `${ promptColor } 3px 0px 0px 0px inset` );
			await expect( options.nth( 1 ) ).toHaveCSS( 'box-shadow', 'none' );
		} );
	}

	test( 'palette section jump does not animate under reduced motion', async ( { page } ) => {
		await page.emulateMedia( { reducedMotion: 'reduce' } );
		await page.goto( '/' );
		await page.evaluate( () => {
			( window as any ).scrollEvents = 0;
			window.addEventListener( 'scroll', () => { ( window as any ).scrollEvents++; } );
		} );

		await page.keyboard.press( 'ControlOrMeta+k' );
		await page.getByRole( 'dialog', { name: 'Command palette' } ).getByRole( 'combobox', { name: 'Command' } ).fill( 'nav contact' );
		await page.keyboard.press( 'Enter' );

		await expect( page.locator( 'section#contact' ) ).toBeInViewport();
		await page.waitForTimeout( 600 );
		expect( await page.evaluate( () => ( window as any ).scrollEvents ) ).toBeLessThanOrEqual( 1 );
	} );

	test( 'opening the palette over the cheatsheet leaves one dialog open', async ( { page } ) => {
		await page.goto( '/' );
		await page.keyboard.press( '?' );
		await expect( page.getByRole( 'dialog', { name: 'Keyboard shortcuts' } ) ).toBeVisible();

		await page.keyboard.press( 'ControlOrMeta+k' );

		await expect( page.getByRole( 'dialog', { name: 'Command palette' } ) ).toBeVisible();
		await expect( page.locator( 'dialog[open]' ) ).toHaveCount( 1 );
	} );

	test( 'palette section commands on another page go to that home section', async ( { page } ) => {
		await page.goto( '/e2e-note-5/' );
		await expect( page.locator( 'section#about' ) ).toHaveCount( 0 );

		await page.keyboard.press( 'ControlOrMeta+k' );
		await page.getByRole( 'dialog', { name: 'Command palette' } ).getByRole( 'combobox', { name: 'Command' } ).fill( 'nav about' );
		await page.keyboard.press( 'Enter' );

		await expect( page ).toHaveURL( /\/#about$/ );
	} );

	test( 'C key opens /cv/', async ( { page } ) => {
		await page.goto( '/' );
		await page.keyboard.press( 'c' );
		await expect( page ).toHaveURL( /\/cv\/$/ );
	} );

	test( 'S key starts no navigation', async ( { page } ) => {
		await page.goto( '/' );
		await page.evaluate( () => {
			( window as any ).navigations = [];
			( window as any ).navigation.addEventListener( 'navigate', ( event: any ) => ( window as any ).navigations.push( event.destination.url ) );
		} );

		await page.keyboard.press( 's' );

		expect( await page.evaluate( () => ( window as any ).navigations ) ).toEqual( [] );
		await expect( page ).toHaveURL( /^https?:\/\/[^/]+\/$/ );
	} );

	test( 'palette has no snake command', async ( { page } ) => {
		await page.goto( '/' );
		await page.keyboard.press( 'ControlOrMeta+k' );
		const palette = page.getByRole( 'dialog', { name: 'Command palette' } );
		await expect( palette.getByRole( 'option' ).first() ).toBeVisible();

		await palette.getByRole( 'combobox', { name: 'Command' } ).fill( 'snake' );

		await expect( palette.getByRole( 'option' ) ).toHaveCount( 0 );
	} );

	test( 'cheatsheet lists C but not S', async ( { page } ) => {
		await page.goto( '/' );
		await page.keyboard.press( '?' );
		const keys = page.getByRole( 'dialog', { name: 'Keyboard shortcuts' } ).locator( 'kbd' );

		await expect( keys.filter( { hasText: /^C$/ } ) ).toBeVisible();
		await expect( keys.filter( { hasText: /^S$/ } ) ).toHaveCount( 0 );
	} );

	test( 'email button copies the address and shows a toast', async ( { page, context } ) => {
		await context.grantPermissions( [ 'clipboard-read', 'clipboard-write' ] );
		await page.goto( '/' );

		await page.locator( '.hero' ).getByRole( 'button', { name: 'email' } ).click();

		await expect( page.getByRole( 'status' ) ).toHaveText( '// copied dhrupo@gmail.com ✓' );
		expect( await page.evaluate( () => navigator.clipboard.readText() ) ).toBe( 'dhrupo@gmail.com' );
	} );

	test( 'email button still copies and shows a toast when the clipboard API rejects', async ( { page, context } ) => {
		await context.grantPermissions( [ 'clipboard-read', 'clipboard-write' ] );
		await page.addInitScript( () => {
			navigator.clipboard.writeText = () => Promise.reject( new DOMException( 'Document is not focused.', 'NotAllowedError' ) );
		} );
		await page.goto( '/' );

		await page.locator( '.hero' ).getByRole( 'button', { name: 'email' } ).click();

		await expect( page.getByRole( 'status' ) ).toHaveText( '// copied dhrupo@gmail.com ✓' );
		expect( await page.evaluate( () => navigator.clipboard.readText() ) ).toBe( 'dhrupo@gmail.com' );
	} );

	test( 'email button shows a failure toast when both copy paths fail', async ( { page } ) => {
		await page.addInitScript( () => {
			navigator.clipboard.writeText = () => Promise.reject( new DOMException( 'Document is not focused.', 'NotAllowedError' ) );
			document.execCommand = () => false;
		} );
		await page.goto( '/' );

		await page.locator( '.hero' ).getByRole( 'button', { name: 'email' } ).click();

		await expect( page.getByRole( 'status' ) ).toHaveText( '// copy failed — dhrupo@gmail.com' );
	} );
} );

test.describe( 'motion', () => {
	async function recordHeroNameLengths( page: Page ) {
		await page.addInitScript( () => {
			const lengths: number[] = [];
			( window as any ).heroNameLengths = lengths;
			new MutationObserver( () => {
				const heroName = document.querySelector( '.hero-name' );
				if ( heroName ) {
					lengths.push( ( heroName.textContent || '' ).length );
				}
			} ).observe( document, { subtree: true, childList: true, characterData: true } );
		} );
	}

	test( 'typewriter types the hero name one letter at a time', async ( { page } ) => {
		await recordHeroNameLengths( page );
		await page.goto( '/' );

		const heroName = page.locator( '.hero-name' );
		await expect( heroName ).toHaveText( HERO_NAME );
		const lengths: number[] = await page.evaluate( () => ( window as any ).heroNameLengths );
		expect( lengths.filter( ( length ) => length > 0 && length < HERO_NAME.length ).length ).toBeGreaterThan( 5 );
	} );

	test( 'typewriter is skipped under reduced motion', async ( { page } ) => {
		await page.emulateMedia( { reducedMotion: 'reduce' } );
		await recordHeroNameLengths( page );
		await page.goto( '/' );
		await page.waitForLoadState( 'load' );

		await expect( page.locator( '.hero-name' ) ).toHaveText( HERO_NAME );
		const lengths: number[] = await page.evaluate( () => ( window as any ).heroNameLengths );
		expect( lengths.filter( ( length ) => length < HERO_NAME.length ) ).toEqual( [] );
	} );

	test( 'footer ticker replaces the loading text with uptime and local time', async ( { page } ) => {
		await page.route( 'https://api.github.com/**', ( route ) => route.fulfill( { json: [] } ) );
		await page.goto( '/' );

		await expect( page.locator( '[data-ticker]' ) ).toHaveText( /^uptime — 7 years coding · \d{2}:\d{2} UTC[+-]\d+(:\d{2})?$/ );
	} );

	for ( const { timezoneId, offset } of [
		{ timezoneId: 'Asia/Kolkata', offset: 'UTC+5:30' },
		{ timezoneId: 'America/St_Johns', offset: 'UTC-3:30' },
		{ timezoneId: 'Asia/Dhaka', offset: 'UTC+6' },
		{ timezoneId: 'America/New_York', offset: 'UTC-5' },
	] ) {
		test.describe( `in ${ timezoneId }`, () => {
			test.use( { timezoneId } );

			test( `footer ticker shows ${ offset }`, async ( { page } ) => {
				await page.clock.setFixedTime( new Date( '2027-01-15T12:00:00Z' ) );
				await page.route( 'https://api.github.com/**', ( route ) => route.fulfill( { json: [] } ) );
				await page.goto( '/' );

				await expect( page.locator( '[data-ticker]' ) ).toHaveText( new RegExp( ` ${ offset.replace( '+', '\\+' ) }$` ) );
			} );
		} );
	}

	test( 'scroll progress bar grows as the page scrolls', async ( { page } ) => {
		await page.goto( '/' );
		const progress = page.locator( '.progress' );
		await expect( progress ).toHaveCSS( 'transform', 'matrix(0, 0, 0, 1, 0, 0)' );

		await page.evaluate( () => window.scrollTo( 0, document.documentElement.scrollHeight ) );

		await expect( progress ).toHaveCSS( 'transform', 'matrix(1, 0, 0, 1, 0, 0)' );
	} );
} );
