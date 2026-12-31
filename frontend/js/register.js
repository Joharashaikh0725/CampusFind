document.getElementById("registerForm").addEventListener("submit", async function(event) {
      event.preventDefault();

      const name = document.getElementById("name").value.trim();
      const college_id = document.getElementById("collegeId").value.trim();
      const college_name = document.getElementById("college").value.trim();
      const email = document.getElementById("email").value.trim();
      const branch = document.getElementById("branch").value;
      const password = document.getElementById("password").value;
      const confirmPassword = document.getElementById("confirmPassword").value;
      const btn = document.getElementById("regBtn");

      if (password !== confirmPassword) {
        alert("Passwords do not match.");
        return;
      }

      if (password.length < 6) {
        alert("Password must be at least 6 characters long.");
        return;
      }

      btn.disabled = true;
      btn.textContent = "CREATING ACCOUNT...";

      try {
        const response = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, college_name, college_id, email, branch, password })
        });

        const data = await response.json();

        if (data.success) {
          alert("Account created successfully! Welcome, " + name);
          window.location.href = "/";
        } else {
          alert(data.error || "Registration failed.");
        }
      } catch (err) {
        alert("Could not connect to server. Please make sure backend is running.");
      } finally {
        btn.disabled = false;
        btn.textContent = "CREATE ACCOUNT";
      }
    });
