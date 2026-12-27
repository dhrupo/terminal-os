import { test, expect } from '@playwright/test';
import { NOTE_FIXTURES } from './global-setup';

test.describe( 'home notes', () => {
	test( 'shows the newest 4 published posts, newest first, linked to each post', async ( { page } ) => {
		await page.goto( '/' );

		const notes = page.locator( 'section#notes' );
		await expect( notes.getByRole( 'heading', { level: 2 } ) ).toHaveText( '~ ls ./notes/' );
		const noteTitles = notes.getByRole( 'heading', { level: 4 } );
		await expect( noteTitles ).toHaveText( [ 'e2e note 5', 'e2e note 4', 'e2e note 3', 'e2e note 2' ] );
		await expect( notes.getByRole( 'link', { name: 'e2e note 5' } ) ).toHaveAttribute( 'href', /\/e2e-note-5\/$/ );
		await expect( notes ).toContainText( 'Excerpt of e2e note 5.' );
	} );

	test( 'never shows a draft, even the newest one', async ( { page } ) => {
		await page.goto( '/' );

		await expect( page.locator( 'section#notes' ).getByRole( 'heading', { level: 4 } ).first() ).toBeVisible();
		await expect( page.locator( 'section#notes' ) ).not.toContainText( NOTE_FIXTURES.draft );
	} );

	test( 'links to all posts at /blog/', async ( { page } ) => {
		await page.goto( '/' );

		await expect( page.locator( 'section#notes' ).getByRole( 'link', { name: /all posts/ } ) ).toHaveAttribute( 'href', '/blog/' );
	} );

	test( 'sits between projects and contact', async ( { page } ) => {
		await page.goto( '/' );

		const sectionIds = await page.locator( 'main section[id]' ).evaluateAll( ( sections ) => sections.map( ( section ) => section.id ) );
		expect( sectionIds ).toEqual( [ 'home', 'about', 'work', 'projects', 'notes', 'contact' ] );
	} );
} );
