#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const USAGE = `Usage: node bin/import-devto.mjs bundle --site <url> --user <name> --devto-user <name> --bundle <file> [--api <url>]
       node bin/import-devto.mjs push|update|undo --site <url> --user <name> --bundle <file> --ledger <file>
bundle logs in to the site's block editor with the password in WP_PASSWORD (use a local test site).
update rewrites only the content of the posts in the ledger, so their ids, URLs and dates stay.
push, update and undo read the application password from WP_APP_PASSWORD.`;
const ANY_POST_STATUS = 'publish,future,draft,pending,private,trash';
const COMMANDS = {
	bundle: { required: [ 'site', 'user', 'devto-user', 'bundle' ], passwordVariable: 'WP_PASSWORD' },
	push: { required: [ 'site', 'user', 'bundle', 'ledger' ], passwordVariable: 'WP_APP_PASSWORD' },
	update: { required: [ 'site', 'user', 'bundle', 'ledger' ], passwordVariable: 'WP_APP_PASSWORD' },
	undo: { required: [ 'site', 'user', 'ledger' ], passwordVariable: 'WP_APP_PASSWORD' },
};
const HTTP_TOO_MANY_REQUESTS = 429;
const DEVTO_ATTEMPTS = 5;
const DEVTO_DEFAULT_WAIT_SECONDS = 5;
const DEVTO_PAGE_SIZE = 100;
const LOGIN_TIMEOUT_MS = 15000;
const LOGIN_FOCUS_WAIT_MS = 1000;
const FETCH_TIMEOUT_MS = 30000;
// WordPress's "no such item" answers; any other error (like rest_no_route) must keep the ledger entry.
const ALREADY_GONE_CODES = [ 'rest_post_invalid_id', 'rest_term_invalid' ];
const DYNAMIC_IMAGE_URL = /https:\/\/media2\.dev\.to\/dynamic\/image\/[^/"\s]+\/([^"\s]+)/g;

function readOptions() {
	const { positionals, values } = parseArgs( {
		allowPositionals: true,
		options: {
			site: { type: 'string' },
			user: { type: 'string' },
			bundle: { type: 'string' },
			ledger: { type: 'string' },
			'devto-user': { type: 'string' },
			api: { type: 'string', default: 'https://dev.to/api' },
		},
	} );
	const [ command ] = positionals;
	const rules = Object.hasOwn( COMMANDS, command ) ? COMMANDS[ command ] : null;
	const password = rules && process.env[ rules.passwordVariable ];
	if ( ! rules || ! password || rules.required.some( ( name ) => ! values[ name ] ) ) {
		throw new Error( USAGE );
	}
	return {
		command,
		site: values.site.replace( /\/$/, '' ),
		user: values.user,
		password,
		bundleFile: values.bundle,
		ledgerFile: values.ledger,
		devtoUser: values[ 'devto-user' ],
		api: values.api.replace( /\/$/, '' ),
	};
}

function createRestClient( site, user, password ) {
	const authorization = 'Basic ' + Buffer.from( `${ user }:${ password }` ).toString( 'base64' );

	return async function callRest( route, { method = 'GET', json, file } = {} ) {
		const headers = { Authorization: authorization };
		let body;
		if ( json ) {
			headers[ 'Content-Type' ] = 'application/json';
			body = JSON.stringify( json );
		} else if ( file ) {
			headers[ 'Content-Type' ] = file.type;
			headers[ 'Content-Disposition' ] = `attachment; filename="${ file.name }"`;
			body = file.bytes;
		}
		const response = await fetch( `${ site }/wp-json/wp/v2/${ route }`, { method, headers, body } );
		const data = await response.json().catch( () => null );
		if ( ! response.ok || null === data ) {
			throw Object.assign( new Error( `${ method } ${ route } failed: ${ response.status } ${ data?.message ?? 'non-JSON response' }` ), {
				code: data?.code,
				data: data?.data,
			} );
		}
		return data;
	};
}

// Ledger ids are only valid on the site that made them; undo on another site would force-delete its posts.
function readLedger( ledgerFile, site ) {
	if ( ! existsSync( ledgerFile ) ) {
		return { site, posts: [], media: [], tags: [] };
	}
	const ledger = JSON.parse( readFileSync( ledgerFile, 'utf8' ) );
	if ( ledger.site !== site ) {
		throw new Error( `${ ledgerFile } belongs to ${ ledger.site ?? 'no site' }, not ${ site }` );
	}
	return ledger;
}

function saveLedger( ledgerFile, ledger ) {
	writeFileSync( ledgerFile, JSON.stringify( ledger, null, '\t' ) + '\n' );
}

// WordPress takes the file type from the name's extension and refuses a name without one.
function nameImageFile( address, type ) {
	const name = path.basename( new URL( address ).pathname );
	const imageExtension = type?.match( /^image\/(\w+)/ )?.[ 1 ];
	return path.extname( name ) || ! imageExtension ? name : `${ name }.${ imageExtension }`;
}

async function uploadImage( callRest, ledger, ledgerFile, source ) {
	const uploaded = ledger.media.find( ( media ) => media.source === source );
	if ( uploaded ) {
		return uploaded;
	}
	// Addresses come from serialized block HTML, where & is written as &amp;.
	const address = source.replaceAll( '&amp;', '&' );
	const response = await fetchWithTimeout( address );
	if ( ! response.ok ) {
		throw new Error( `Image download failed (${ response.status }): ${ source }` );
	}
	const type = response.headers.get( 'content-type' );
	const file = { name: nameImageFile( address, type ), type, bytes: Buffer.from( await response.arrayBuffer() ) };
	const media = await callRest( 'media', { method: 'POST', file } );
	const entry = { source, id: media.id, url: media.source_url };
	ledger.media.push( entry );
	saveLedger( ledgerFile, ledger );
	return entry;
}

async function pointContentAtUploadedImages( callRest, ledger, ledgerFile, post ) {
	let content = post.content;
	for ( const source of post.images ) {
		const image = await uploadImage( callRest, ledger, ledgerFile, source );
		content = content.split( `src="${ source }"` ).join( `src="${ image.url }"` );
	}
	return content;
}

async function findOrCreateTag( callRest, ledger, ledgerFile, name ) {
	let tag;
	try {
		tag = await callRest( 'tags', { method: 'POST', json: { name } } );
	} catch ( error ) {
		// A taken name returns the existing tag's id; that tag is not ours, so it stays out of the ledger.
		if ( 'term_exists' === error.code ) {
			return error.data.term_id;
		}
		throw error;
	}
	ledger.tags.push( { name, id: tag.id } );
	saveLedger( ledgerFile, ledger );
	return tag.id;
}

// Trashing renames a post's slug to "<slug>__trashed", first cutting the slug to 191 characters
// and any dash it then ends with (wp_truncate_slug), so a post can hold either name.
function slugsOfPost( slug ) {
	return [ slug, `${ slug.slice( 0, 191 ).replace( /-+$/, '' ) }__trashed` ];
}

async function pushPost( callRest, ledger, ledgerFile, post ) {
	if ( ledger.posts.some( ( made ) => made.slug === post.slug ) ) {
		console.log( `kept: ${ post.slug }` );
		return true;
	}
	const slugs = slugsOfPost( post.slug ).map( encodeURIComponent ).join( ',' );
	const holders = await callRest( `posts?context=edit&status=${ ANY_POST_STATUS }&slug=${ slugs }` );
	if ( holders.length ) {
		const reason = holders.every( ( holder ) => 'trash' === holder.status ) ? 'in trash' : 'not ours';
		console.error( `skipped: ${ reason }: ${ post.slug }` );
		return false;
	}
	const cover = post.cover ? await uploadImage( callRest, ledger, ledgerFile, post.cover ) : null;
	const content = await pointContentAtUploadedImages( callRest, ledger, ledgerFile, post );
	const tagIds = [];
	for ( const name of post.tags ) {
		tagIds.push( await findOrCreateTag( callRest, ledger, ledgerFile, name ) );
	}
	const created = await callRest( 'posts', {
		method: 'POST',
		json: {
			slug: post.slug,
			title: post.title,
			date_gmt: post.date,
			excerpt: post.excerpt,
			content,
			status: 'publish',
			tags: tagIds,
			featured_media: cover?.id ?? 0,
		},
	} );
	ledger.posts.push( { slug: post.slug, siteSlug: created.slug, id: created.id } );
	saveLedger( ledgerFile, ledger );
	console.log( `made: ${ post.slug } (post ${ created.id })` );
	return true;
}

async function push( callRest, site, bundleFile, ledgerFile ) {
	const { posts } = JSON.parse( readFileSync( bundleFile, 'utf8' ) );
	const ledger = readLedger( ledgerFile, site );
	// Write before any request, so a ledger path that cannot be written fails before anything is made.
	saveLedger( ledgerFile, ledger );
	for ( const post of posts ) {
		if ( ! await pushPost( callRest, ledger, ledgerFile, post ) ) {
			process.exitCode = 1;
		}
	}
}

function readExistingLedger( ledgerFile, site ) {
	if ( ! existsSync( ledgerFile ) ) {
		throw new Error( `No ledger file: ${ ledgerFile }` );
	}
	return readLedger( ledgerFile, site );
}

async function update( callRest, site, bundleFile, ledgerFile ) {
	const ledger = readExistingLedger( ledgerFile, site );
	const { posts } = JSON.parse( readFileSync( bundleFile, 'utf8' ) );
	// Same reason as push: a new image upload must never happen before the ledger can record it.
	saveLedger( ledgerFile, ledger );
	for ( const item of ledger.posts ) {
		const post = posts.find( ( bundlePost ) => bundlePost.slug === item.slug );
		const result = await updatePost( callRest, ledger, ledgerFile, item, post );
		if ( 'updated' !== result ) {
			console.error( `skipped: ${ result }: ${ item.slug }` );
			process.exitCode = 1;
			continue;
		}
		console.log( `updated: ${ item.slug } (post ${ item.id })` );
	}
}

async function updatePost( callRest, ledger, ledgerFile, item, post ) {
	if ( ! post ) {
		return 'not in bundle';
	}
	const found = await findLedgerItem( callRest, 'posts', item );
	if ( ! found ) {
		return 'gone';
	}
	if ( ! IS_LEDGER_ITEM.posts( item, found ) ) {
		return 'not ours';
	}
	if ( 'trash' === found.status ) {
		return 'in trash';
	}
	if ( ! await checkReusedImages( callRest, ledger, ledgerFile, post ) ) {
		return 'image not ours';
	}
	const content = await pointContentAtUploadedImages( callRest, ledger, ledgerFile, post );
	await callRest( `posts/${ item.id }`, { method: 'POST', json: { content } } );
	return 'updated';
}

// An image deleted from the site leaves the ledger, so uploadImage uploads it again.
async function checkReusedImages( callRest, ledger, ledgerFile, post ) {
	for ( const image of ledger.media.filter( ( media ) => post.images.includes( media.source ) ) ) {
		const found = await findLedgerItem( callRest, 'media', image );
		if ( ! found ) {
			ledger.media.splice( ledger.media.indexOf( image ), 1 );
			saveLedger( ledgerFile, ledger );
		} else if ( removeImageEditSuffix( image.url ) !== removeImageEditSuffix( found.source_url ) ) {
			return false;
		}
	}
	return true;
}

// Cropping or rotating an image in wp-admin renames its file to "<name>-e<13+ digits>.<ext>" but keeps its id.
function removeImageEditSuffix( url ) {
	return url.replace( /-e\d{13,}(?=\.\w+$)/, '' );
}

async function undo( callRest, site, ledgerFile ) {
	const ledger = readExistingLedger( ledgerFile, site );
	for ( const route of [ 'posts', 'media', 'tags' ] ) {
		for ( const item of [ ...ledger[ route ] ] ) {
			const result = await deleteLedgerItem( callRest, route, item );
			if ( 'not ours' === result ) {
				console.error( `skipped: not ours: ${ route } ${ item.id }` );
				process.exitCode = 1;
				continue;
			}
			ledger[ route ].splice( ledger[ route ].indexOf( item ), 1 );
			saveLedger( ledgerFile, ledger );
			console.log( `${ result }: ${ route } ${ item.id }` );
		}
	}
}

// A site rebuilt at the same address can give a ledger id to new content, so the id alone does not prove it is ours.
const IS_LEDGER_ITEM = {
	posts: ( item, found ) => slugsOfPost( item.siteSlug ?? item.slug ).includes( found.slug ),
	media: ( item, found ) => item.url === found.source_url,
	tags: ( item, found ) => item.name === found.name,
};

function findLedgerItem( callRest, route, item ) {
	return callRest( `${ route }/${ item.id }?context=edit` ).catch( ( error ) => {
		if ( ! ALREADY_GONE_CODES.includes( error.code ) ) {
			throw error;
		}
		return null;
	} );
}

async function deleteLedgerItem( callRest, route, item ) {
	const found = await findLedgerItem( callRest, route, item );
	if ( ! found ) {
		return 'already gone';
	}
	if ( ! IS_LEDGER_ITEM[ route ]( item, found ) ) {
		return 'not ours';
	}
	await callRest( `${ route }/${ item.id }?force=true`, { method: 'DELETE' } );
	return 'deleted';
}

async function fetchWithTimeout( url ) {
	try {
		return await fetch( url, { signal: AbortSignal.timeout( FETCH_TIMEOUT_MS ) } );
	} catch ( error ) {
		throw 'TimeoutError' === error.name ? new Error( `Request timed out: ${ url }` ) : error;
	}
}

async function fetchDevtoJson( url ) {
	let response = await fetchWithTimeout( url );
	for ( let attempt = 1; HTTP_TOO_MANY_REQUESTS === response.status && attempt < DEVTO_ATTEMPTS; attempt++ ) {
		const waitSeconds = Number( response.headers.get( 'retry-after' ) ) || DEVTO_DEFAULT_WAIT_SECONDS;
		await new Promise( ( resolve ) => setTimeout( resolve, waitSeconds * 1000 ) );
		response = await fetchWithTimeout( url );
	}
	if ( ! response.ok ) {
		throw new Error( `dev.to request failed (${ response.status }): ${ url }` );
	}
	return response.json();
}

async function listDevtoArticles( api, devtoUser ) {
	const articles = [];
	for ( let page = 1; ; page++ ) {
		const batch = await fetchDevtoJson( `${ api }/articles?username=${ encodeURIComponent( devtoUser ) }&per_page=${ DEVTO_PAGE_SIZE }&page=${ page }` );
		if ( ! batch.length ) {
			return articles;
		}
		articles.push( ...batch );
	}
}

function swapDynamicImageUrls( text ) {
	return text.replace( DYNAMIC_IMAGE_URL, ( _, original ) => decodeURIComponent( original ) );
}

// wp.blocks.rawHandler is browser-only, so the conversion runs inside a logged-in block editor.
async function openBlockEditor( browser, site, user, password ) {
	const page = await browser.newPage();
	await page.goto( `${ site }/wp-login.php` );
	// wp-login.php focuses and selects this box after 200 ms; text typed before then can land in the wrong box.
	// Sites can turn that autofocus off, so a box that never gets focus is no error.
	await page.locator( '#user_login:focus' ).waitFor( { timeout: LOGIN_FOCUS_WAIT_MS } ).catch( () => {} );
	await page.fill( '#user_login', user );
	await page.fill( '#user_pass', password );
	await Promise.all( [ page.waitForURL( /\/wp-admin\//, { timeout: LOGIN_TIMEOUT_MS } ), page.click( '#wp-submit' ) ] ).catch( () => {
		throw new Error( `Login failed for ${ user } on ${ site }` );
	} );
	await page.goto( `${ site }/wp-admin/post-new.php` );
	await page.waitForFunction( () => window.wp?.blocks?.getBlockType( 'core/paragraph' ) );
	return page;
}

function convertToBlocks( page, html ) {
	return page.evaluate( ( articleHtml ) => {
		const body = new DOMParser().parseFromString( articleHtml, 'text/html' ).body;
		body.querySelectorAll( '.highlight__panel' ).forEach( ( panel ) => panel.remove() );
		body.querySelectorAll( ':is(h1, h2, h3, h4, h5, h6) > a[name]' ).forEach( ( anchor ) => anchor.remove() );
		// The converter keeps a classed div as one raw HTML block, so dev.to's wrappers must go for code and tables to convert.
		body.querySelectorAll( 'a.article-body-image-wrapper, div.highlight, div.table-wrapper-paragraph' ).forEach( ( wrapper ) => wrapper.replaceWith( ...wrapper.childNodes ) );
		body.querySelectorAll( 'pre > code' ).forEach( ( code ) => ( code.textContent = code.textContent ) );
		// The converter turns a newline in a list item's own text into a <br>.
		body.querySelectorAll( 'li' ).forEach( ( item ) => {
			item.childNodes.forEach( ( child ) => {
				if ( Node.TEXT_NODE === child.nodeType ) {
					child.textContent = child.textContent.replace( /\s*\n\s*/g, ' ' );
				}
			} );
			if ( Node.TEXT_NODE === item.firstChild?.nodeType ) {
				item.firstChild.textContent = item.firstChild.textContent.trimStart();
			}
			if ( Node.TEXT_NODE === item.lastChild?.nodeType ) {
				item.lastChild.textContent = item.lastChild.textContent.trimEnd();
			}
		} );
		// Moving an image out of its <p> into a figure leaves that <p> as an empty paragraph block.
		const blocks = window.wp.blocks.rawHandler( { HTML: body.innerHTML } ).filter(
			( block ) => 'core/paragraph' !== block.name || String( block.attributes.content ?? '' ).trim()
		);
		return window.wp.blocks.serialize( blocks );
	}, html );
}

async function bundle( options ) {
	const summaries = await listDevtoArticles( options.api, options.devtoUser );
	if ( ! summaries.length ) {
		throw new Error( `No dev.to articles found for ${ options.devtoUser }` );
	}
	const { chromium } = await import( 'playwright' );
	const browser = await chromium.launch();
	const posts = [];
	const devtoSlugBySlug = new Map();
	try {
		const page = await openBlockEditor( browser, options.site, options.user, options.password );
		for ( const { id } of summaries ) {
			const article = await fetchDevtoJson( `${ options.api }/articles/${ id }` );
			const content = await convertToBlocks( page, swapDynamicImageUrls( article.body_html ) );
			const post = {
				slug: article.slug.replace( /-[a-z0-9]+$/, '' ),
				title: article.title,
				date: article.published_at,
				excerpt: article.description,
				tags: article.tag_list.split( ',' ).map( ( tag ) => tag.trim() ).filter( Boolean ),
				cover: article.cover_image ? swapDynamicImageUrls( article.cover_image ) : null,
				images: [ ...content.matchAll( /<img [^>]*src="([^"]+)"/g ) ].map( ( match ) => match[ 1 ] ),
				content,
			};
			// A clash would make push print "kept:" for the second post and never import it.
			if ( devtoSlugBySlug.has( post.slug ) ) {
				throw new Error( `Two dev.to articles get the post slug ${ post.slug }: ${ devtoSlugBySlug.get( post.slug ) } and ${ article.slug }` );
			}
			devtoSlugBySlug.set( post.slug, article.slug );
			posts.push( post );
			console.log( `bundled: ${ post.slug }` );
		}
	} finally {
		await browser.close();
	}
	writeFileSync( options.bundleFile, JSON.stringify( { posts }, null, '\t' ) + '\n' );
}

async function main() {
	const options = readOptions();
	if ( 'bundle' === options.command ) {
		await bundle( options );
		return;
	}
	const callRest = createRestClient( options.site, options.user, options.password );
	if ( 'push' === options.command ) {
		await push( callRest, options.site, options.bundleFile, options.ledgerFile );
	} else if ( 'update' === options.command ) {
		await update( callRest, options.site, options.bundleFile, options.ledgerFile );
	} else {
		await undo( callRest, options.site, options.ledgerFile );
	}
}

main().catch( ( error ) => {
	console.error( error.cause ? `${ error.message }: ${ error.cause.message || error.cause.code }` : error.message );
	process.exitCode = 1;
} );
