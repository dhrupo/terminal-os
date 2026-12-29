import { runWp } from './wp-cli';

export const NOTE_FIXTURES = {
	published: [ 'e2e note 1', 'e2e note 2', 'e2e note 3', 'e2e note 4', 'e2e note 5' ],
	draft: 'e2e draft note',
};

export const SINGLE_POST_TAG = 'e2e-tag';

export const SINGULAR_FIXTURES = [
	{ type: 'post', slug: 'e2e-single-post', title: 'e2e single post', body: 'Full body of the e2e single post, past any excerpt.' },
	{ type: 'page', slug: 'e2e-single-page', title: 'e2e single page', body: 'Full body of the e2e single page, past any excerpt.' },
];

// Dated 2002 so they fill /blog/ past one page but never reach the 4 newest posts on Home.
const OLDER_POST_TITLES = [ 1, 2, 3, 4, 5, 6 ].map( ( number ) => `e2e older post ${ number }` );

// Core's sample post on a fresh site is newer than the notes, so it would top the newest-first lists.
export const deleteSamplePost = `
$sample = get_page_by_path( 'hello-world', OBJECT, 'post' );
if ( $sample && 'Hello world!' === $sample->post_title && $sample->post_date_gmt === $sample->post_modified_gmt ) {
	wp_delete_post( $sample->ID, true );
}
`;

// Create-if-missing by slug, so parallel or repeated runs never duplicate posts.
// Note dates are minutes before now, so the notes are the newest posts on a fresh site.
const createNoteFixtures = `
$fixtures = json_decode( '${ JSON.stringify( NOTE_FIXTURES ) }', true );
$older    = json_decode( '${ JSON.stringify( OLDER_POST_TITLES ) }', true );
$now      = current_time( 'timestamp' );
$posts    = array();
foreach ( $fixtures['published'] as $index => $title ) {
	$posts[] = array( $title, 'publish', gmdate( 'Y-m-d H:i:s', $now - ( count( $fixtures['published'] ) - $index ) * 60 ) );
}
$posts[] = array( $fixtures['draft'], 'draft', gmdate( 'Y-m-d H:i:s', $now ) );
foreach ( $older as $index => $title ) {
	$posts[] = array( $title, 'publish', sprintf( '2002-01-%02d 00:00:00', $index + 1 ) );
}
foreach ( $posts as $post ) {
	$slug = sanitize_title( $post[0] );
	if ( get_page_by_path( $slug, OBJECT, 'post' ) ) {
		continue;
	}
	wp_insert_post( array(
		'post_title'   => $post[0],
		'post_name'    => $slug,
		'post_status'  => $post[1],
		'post_date'    => $post[2],
		'post_excerpt' => 'Excerpt of ' . $post[0] . '.',
	) );
}
`;

// Dated 2001 so the single post never shows among the newest notes on the home page.
const createSingularFixtures = `
$fixtures = json_decode( '${ JSON.stringify( SINGULAR_FIXTURES ) }', true );
foreach ( $fixtures as $fixture ) {
	$slug = $fixture['slug'];
	if ( get_page_by_path( $slug, OBJECT, $fixture['type'] ) ) {
		continue;
	}
	wp_insert_post( array(
		'post_type'    => $fixture['type'],
		'post_title'   => $fixture['title'],
		'post_name'    => $slug,
		'post_status'  => 'publish',
		'post_date'    => '2001-01-01 00:00:00',
		'post_content' => '<!-- wp:paragraph --><p>' . $fixture['body'] . '</p><!-- /wp:paragraph -->',
		'post_excerpt' => 'Short excerpt only.',
	) );
}
`;

export const CODE_SAMPLE = 'function greet() {\n\treturn "<b>hi</b>";\n}\n\n  // two-space indent kept\nconst longLine = "' + 'x'.repeat( 200 ) + '";';

// A long code line, a wide table and a quote, so phone tests can catch sideways scroll; a list and inline code for the post look.
const WIDE_TABLE_CELL = 'https://example.com/a-very-long-unbreakable-path-segment-for-phone-layout-checks';

// Over core's 55-word auto excerpt, so the share description gets trimmed.
// The link has no hyphen, so browsers find no break point in it on a phone.
const UNBREAKABLE_LINK = 'https://example.com/?token=' + 'abcdefghij'.repeat( 8 );
const LONG_LINK_PARAGRAPH = `Read more at <a href="${ UNBREAKABLE_LINK }">${ UNBREAKABLE_LINK }</a> ` + Array.from( { length: 60 }, ( _, index ) => `word${ index + 1 }` ).join( ' ' );

// Updates the content on every setup, so a post made by an older setup gets the table and quote too.
// The page holds the code block alone, to check pages keep core's code box.
const createCodePosts = `
$code       = json_decode( '${ JSON.stringify( CODE_SAMPLE ) }' );
$cell       = '${ WIDE_TABLE_CELL }';
$code_block = '<!-- wp:code --><pre class="wp-block-code"><code>' . esc_html( $code ) . '</code></pre><!-- /wp:code -->';
$content    = $code_block
	. '<!-- wp:table --><figure class="wp-block-table"><table><thead><tr><th>link</th><th>link</th><th>link</th></tr></thead>'
	. '<tbody><tr><td>' . $cell . '</td><td>' . $cell . '</td><td>' . $cell . '</td></tr></tbody></table></figure><!-- /wp:table -->'
	. '<!-- wp:quote --><blockquote class="wp-block-quote"><!-- wp:paragraph --><p>A quote inside the code post, with <code>inline code</code>.</p><!-- /wp:paragraph --></blockquote><!-- /wp:quote -->'
	. '<!-- wp:paragraph --><p>${ LONG_LINK_PARAGRAPH }</p><!-- /wp:paragraph -->'
	. '<!-- wp:list --><ul class="wp-block-list"><!-- wp:list-item --><li>A list item</li><!-- /wp:list-item --></ul><!-- /wp:list -->'
	. '<!-- wp:paragraph --><p>Run <code>npm test</code> first.</p><!-- /wp:paragraph -->'
	. '<!-- wp:buttons --><div class="wp-block-buttons"><!-- wp:button --><div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="https://example.com/">Get the code</a></div><!-- /wp:button --></div><!-- /wp:buttons -->';
$protected  = '<!-- wp:paragraph --><p>Secret body.</p><!-- /wp:paragraph -->';
// The protected post's excerpt must stay hidden; the code-only post's auto excerpt is empty.
$fixtures   = array(
	array( 'post', 'e2e-code-post', 'e2e code post', $content, '', '' ),
	array( 'page', 'e2e-code-page', 'e2e code page', $code_block, '', '' ),
	array( 'post', 'e2e-protected-post', 'e2e protected post', $protected, 'Secret excerpt.', 'e2e-password' ),
	array( 'post', 'e2e-code-only-post', 'e2e code only post', $code_block, '', '' ),
);
foreach ( $fixtures as $fixture ) {
	$post     = array(
		'post_type'     => $fixture[0],
		'post_name'     => $fixture[1],
		'post_title'    => $fixture[2],
		'post_content'  => $fixture[3],
		'post_excerpt'  => $fixture[4],
		'post_password' => $fixture[5],
		'post_status'   => 'publish',
		'post_date'     => '2002-02-01 00:00:00',
	);
	$existing = get_page_by_path( $fixture[1], OBJECT, $fixture[0] );
	if ( $existing ) {
		$post['ID'] = $existing->ID;
	}
	wp_insert_post( $post );
}
`;

// Runs on every setup, so a post made before tags and covers existed gets them too.
const addTagAndCoverToSinglePost = `
$post = get_page_by_path( 'e2e-single-post', OBJECT, 'post' );
wp_set_post_tags( $post->ID, '${ SINGLE_POST_TAG }', true );
if ( ! has_post_thumbnail( $post->ID ) ) {
	require_once ABSPATH . 'wp-admin/includes/file.php';
	require_once ABSPATH . 'wp-admin/includes/media.php';
	require_once ABSPATH . 'wp-admin/includes/image.php';
	$tmp_file = wp_tempnam( 'e2e-cover.png' );
	copy( get_theme_file_path( 'assets/img/og-cover.png' ), $tmp_file );
	$cover_id = media_handle_sideload( array( 'name' => 'e2e-cover.png', 'tmp_name' => $tmp_file ), $post->ID );
	set_post_thumbnail( $post->ID, $cover_id );
}
`;

export default function globalSetup() {
	runWp( [ 'eval', deleteSamplePost + createNoteFixtures + createSingularFixtures + createCodePosts + addTagAndCoverToSinglePost ] );
}
