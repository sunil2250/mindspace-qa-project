async function handleGoogleLogin(response) {
    const idToken = response?.credential;

    if (!idToken) {
        setStatus("loginResult", "Google sign-in failed: missing credential.", "error");
        return;
    }

    setStatus("loginResult", "Signing in with Google…", "info");

    const query = `
        query {
            getCurrentUser {
                userId
                email
            }
        }
    `;

    try {
        const result = await fetch(APPSYNC_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": idToken
            },
            body: JSON.stringify({
                query: query
            })
        });

        const data = await result.json();

        if (!result.ok || data.errors) {
            const msg = data.errors
                ? data.errors.map(err => err.message).join(", ")
                : (data.message || "Google authentication failed.");
            setStatus("loginResult", `Google sign-in failed: ${msg}`, "error");
            return;
        }

        const user = data.data?.getCurrentUser;

        if (!user) {
            setStatus("loginResult", "Google sign-in failed: user not found.", "error");
            return;
        }

        localStorage.setItem("id_token", idToken);
        localStorage.removeItem("mindspace_mode");
        localStorage.removeItem("mindspace_is_admin");

        showApplication();

        if (user.email) {
            getElement("userEmail").textContent = user.email;
            getElement("profileEmail").value = user.email;
            getElement("profileEmailSummary").textContent = user.email;
            getElement("initial").textContent = user.email[0].toUpperCase();
            getElement("profileInitial").textContent = user.email[0].toUpperCase();
        }
        if (user.userId) {
            getElement("profileUserId").value = user.userId;
        }

        await loadNotes();
        showToast("Signed in with Google.");
    } catch (error) {
        console.error("AppSync request failed:", error);
        setStatus("loginResult", "Could not connect to Google auth backend.", "error");
    }
}
