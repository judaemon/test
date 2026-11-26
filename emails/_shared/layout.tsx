/** @jsxImportSource react */

import type { ReactNode } from "react";
import {
	Body,
	Button,
	Container,
	Head,
	Heading,
	Hr,
	Html,
	Img,
	Link,
	Preview,
	Section,
	Text,
} from "react-email";
import { color, DEFAULT_SITE_URL, sans, serif } from "./theme";

export function Layout({
	preview,
	siteUrl = DEFAULT_SITE_URL,
	children,
}: {
	/** The line inboxes show next to the subject. */
	preview: string;
	siteUrl?: string;
	children: ReactNode;
}) {
	return (
		<Html lang="en">
			<Head />
			<Preview>{preview}</Preview>
			<Body
				style={{
					backgroundColor: color.cream,
					fontFamily: sans,
					color: color.ink,
					margin: 0,
					padding: "24px 0",
				}}
			>
				<Container
					style={{ maxWidth: 560, margin: "0 auto", padding: "0 16px" }}
				>
					<Section style={{ textAlign: "center", padding: "8px 0 20px" }}>
						<Link href={siteUrl}>
							<Img
								src={`${siteUrl}/images/brand/logo-transparent.png`}
								alt="ORAIA"
								width="120"
								style={{ margin: "0 auto" }}
							/>
						</Link>
					</Section>
					<Section
						style={{
							backgroundColor: color.white,
							borderRadius: 16,
							border: `1px solid ${color.petal100}`,
							padding: "32px 28px",
						}}
					>
						{children}
					</Section>
					<Footer />
				</Container>
			</Body>
		</Html>
	);
}

function Footer() {
	return (
		<Section style={{ textAlign: "center", padding: "20px 8px 0" }}>
			<Text
				style={{
					fontSize: 12,
					lineHeight: "18px",
					color: color.muted,
					margin: 0,
				}}
			>
				ORAIA · Baguio City, Benguet
			</Text>
			<Text
				style={{
					fontSize: 12,
					lineHeight: "18px",
					color: color.muted,
					margin: "4px 0 0",
				}}
			>
				Questions? Message us on{" "}
				<Link
					href="https://www.instagram.com/oraia_ph"
					style={{ color: color.petal700 }}
				>
					Instagram
				</Link>{" "}
				or call 0976 037 6638.
			</Text>
		</Section>
	);
}

export function Title({ children }: { children: ReactNode }) {
	return (
		<Heading
			as="h1"
			style={{
				fontFamily: serif,
				fontSize: 26,
				lineHeight: "32px",
				fontWeight: 600,
				color: color.petal900,
				margin: "0 0 12px",
			}}
		>
			{children}
		</Heading>
	);
}

export function P({ children }: { children: ReactNode }) {
	return (
		<Text style={{ fontSize: 15, lineHeight: "24px", margin: "0 0 14px" }}>
			{children}
		</Text>
	);
}

export function CallToAction({
	href,
	children,
}: {
	href: string;
	children: ReactNode;
}) {
	return (
		<Section style={{ textAlign: "center", padding: "12px 0 8px" }}>
			<Button
				href={href}
				style={{
					backgroundColor: color.petal700,
					color: color.white,
					fontSize: 15,
					fontWeight: 600,
					borderRadius: 999,
					padding: "14px 28px",
					textDecoration: "none",
				}}
			>
				{children}
			</Button>
		</Section>
	);
}

/** The plain link under a button, for clients that block buttons. */
export function LinkFallback({ href }: { href: string }) {
	return (
		<Text
			style={{
				fontSize: 12,
				lineHeight: "18px",
				color: color.muted,
				margin: "8px 0 0",
			}}
		>
			Or open this link:{" "}
			<Link
				href={href}
				style={{ color: color.petal700, wordBreak: "break-all" }}
			>
				{href}
			</Link>
		</Text>
	);
}

/** A tinted box for the one thing the reader must do or know. */
export function Notice({
	tone = "petal",
	children,
}: {
	tone?: "petal" | "warn";
	children: ReactNode;
}) {
	const warn = tone === "warn";
	return (
		<Section
			style={{
				backgroundColor: warn ? color.warnBg : color.petal50,
				borderRadius: 12,
				padding: "14px 16px",
				margin: "4px 0 18px",
			}}
		>
			<Text
				style={{
					fontSize: 14,
					lineHeight: "22px",
					color: warn ? color.warnInk : color.petal900,
					margin: 0,
				}}
			>
				{children}
			</Text>
		</Section>
	);
}

export function Divider() {
	return <Hr style={{ borderColor: color.petal100, margin: "20px 0" }} />;
}
