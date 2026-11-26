/** @jsxImportSource react */
import { CallToAction, Layout, LinkFallback, P, Title } from "./_shared/layout";

/** Better Auth's `emailVerification.sendVerificationEmail`. */
export interface VerifyEmailProps {
	name: string;
	url: string;
	siteUrl?: string;
}

export const subject = () => "Confirm your email for ORAIA";

export default function VerifyEmail({ name, url, siteUrl }: VerifyEmailProps) {
	return (
		<Layout
			preview="Confirm your email to finish signing up."
			siteUrl={siteUrl}
		>
			<Title>Confirm your email</Title>
			<P>
				Hi {name}, tap the button to confirm this is your email and finish
				signing up.
			</P>
			<CallToAction href={url}>Confirm email</CallToAction>
			<LinkFallback href={url} />
			<P>
				<span style={{ fontSize: 13, color: "#7a6a6f" }}>
					Didn't sign up? You can ignore this email.
				</span>
			</P>
		</Layout>
	);
}

VerifyEmail.PreviewProps = {
	name: "Maria",
	url: "https://oraiashop.com/api/auth/verify-email?token=sample-token",
} satisfies VerifyEmailProps;
