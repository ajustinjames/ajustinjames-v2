import { getCollection } from "astro:content";
import { readFile } from "node:fs/promises";
import { Resvg } from "@resvg/resvg-js";
import type { APIRoute } from "astro";
import satori from "satori";

const font = readFile(
	new URL(
		import.meta.resolve(
			"@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff",
		),
	),
);

export async function getStaticPaths() {
	const posts = await getCollection("blog");
	return posts.map(({ id, data }) => ({
		params: { slug: id },
		props: { title: data.title },
	}));
}

function block(style: Record<string, string | number>, children: unknown) {
	return { type: "div", props: { style, children } };
}

export const GET: APIRoute<{ title: string }> = async ({ props }) => {
	const ink = "#1a1a1a";
	const heading = block(
		{ fontSize: 30, borderBottom: "10px solid #ff4f00", paddingBottom: 18 },
		"AJUSTINJAMES.COM / BLOG",
	);
	const title = block(
		{
			fontSize: Math.min(76, Math.floor(500 / Math.sqrt(props.title.length))),
			lineHeight: 1.1,
			wordBreak: "break-word",
		},
		props.title,
	);
	const card = block(
		{
			display: "flex",
			flexDirection: "column",
			justifyContent: "space-between",
			boxSizing: "border-box",
			width: 1072,
			height: 502,
			padding: 48,
			border: `4px solid ${ink}`,
			boxShadow: `16px 16px 0 ${ink}`,
			backgroundColor: "white",
			color: ink,
		},
		[heading, title],
	);
	const canvas = block(
		{
			display: "flex",
			justifyContent: "center",
			alignItems: "center",
			backgroundColor: "#f0f0ec",
			width: 1200,
			height: 630,
		},
		card,
	);
	const svg = await satori(canvas, {
		width: 1200,
		height: 630,
		fonts: [{ name: "JetBrains Mono", data: await font, weight: 700 }],
	});
	const png = new Resvg(svg).render().asPng();
	return new Response(new Uint8Array(png), {
		headers: { "Content-Type": "image/png" },
	});
};
