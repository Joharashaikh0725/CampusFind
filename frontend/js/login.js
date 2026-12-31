if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      const dbx = document.getElementById("demoAccountsBox");
      if (dbx) dbx.style.display = "block";
    }

    function fillLogin(email, pwd, role) {
      document.getElementById("email").value = email;
      document.getElementById("password").value = pwd;
      document.getElementById("role").value = role;
    }

    document.getElementById("loginForm").addEventListener("submit", async function(event) {
      event.preventDefault();

      const role = document.getElementById("role").value;
      const identifier = document.getElementById("email").value.trim();
      const password = document.getElementById("password").value.trim();
      const btn = document.getElementById("loginBtn");

      if (identifier === "" || password === "") {
        alert("Please enter your College ID / Email and Password.");
        return;
      }

      btn.disabled = true;
      btn.textContent = "VERIFYING...";

      try {
        const response = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ identifier, password, role })
        });

        const data = await response.json();

        if (data.success) {
          alert(`Welcome back, ${data.user.name}!`);
          window.location.href = data.user.role === "admin" ? "/admin" : "/";
        } else {
          alert(data.error || "Login failed. Please check your credentials.");
        }
      } catch (err) {
        alert("Could not connect to backend server. Make sure 'python app.py' is running.");
      } finally {
        btn.disabled = false;
        btn.textContent = "LOGIN";
      }
    });
