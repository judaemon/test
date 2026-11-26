/** @jsxImportSource react */
import { CallToAction, Layout, LinkFallback, P, Title } from "./_shared/layout";

/** Better Auth's `emailAndPassword.sendResetPassword`. */
export interface ResetPasswordProps {
	name: string;
	url: string;
	/** How long the link works, e.g. "1 hour". */
	expiresIn?: string;
	siteUrl?: string;
}

export const subject = () => "Reset your ORAIA password";

export default function ResetPassword({
	name,
	url,
	expiresIn = "1 hour",
	siteUrl,
}: ResetPasswordProps) {
	return (
		<Layout
			preview="Here's the link to choose a new password."
			siteUrl={siteUrl}
		>
			<Title>Reset your password</Title>
			<P>
				Hi {name}, tap the button to choose a new password. The link works for{" "}
				{expiresIn}.
			</P>
			<CallToAction href={url}>Choose a new password</CallToAction>
			<LinkFallback href={url} />
			<P>
				<span style={{ fontSize: 13, color: "#7a6a6f" }}>
					Didn't ask for this? Ignore this email and your password stays the
					same.
				</span>
			</P>
		</Layout>
	);
}

ResetPassword.PreviewProps = {
	name: "Maria",
	url: "https://oraiashop.com/reset-password?token=sample-token",
} satisfies ResetPasswordProps;
