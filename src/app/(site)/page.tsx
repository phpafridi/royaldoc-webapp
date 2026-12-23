import { redirect } from "next/navigation";

// The website already exists; in this standalone build the home page just opens the management app.
export default function Home() {
  redirect("/admin");
}
