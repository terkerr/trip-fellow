# Trip Fellow — Automated System & UI Testing Report

- **Generated At (UTC)**: `2026-12-27T12:50:49.218Z`
- **Functional Coverage**: `96%` (24/25 UCs with >= 5 passing automated scenarios; implemented in current milestone: 25/25)
- **Playwright Executed Tests**: 124 Passed / 1 Failed / 125 Total

## System Testing Code Coverage (Separate from Unit Testing)

| Layer | Statement Coverage (Gate >= 80%) | Method (Function) Coverage | Branch Coverage | HTML Report |
| --- | :---: | :---: | :---: | --- |
| **Backend (FastAPI + coverage.py)** | `79.74%` (3436/4309) | `86.43%` (191/221) | `51.96%` (582/1120) | `reports/coverage/backend-system/index.html` |
| **Frontend (Vite Istanbul + NYC)** | `69.58%` (1954/2808) | `63.62%` (481/756) | `65.83%` (1738/2640) | `reports/coverage/frontend-system/index.html` |

## Use Case Functional Coverage Matrix (UC 2.1 to UC 2.25)

| UC ID | Use Case | Owner | Milestone Status | Mapped Scenarios | Passed | Meets >= 5 |
| --- | --- | --- | --- | :---: | :---: | :---: |
| UC 2.1 | Register Account via Email | Lê Trần Quang Huy | implemented | 5 | 5 | Yes |
| UC 2.2 | Log In | Lê Trần Quang Huy | implemented | 5 | 5 | Yes |
| UC 2.3 | Change Account Password | Lê Trần Quang Huy | implemented | 5 | 5 | Yes |
| UC 2.4 | Manage Custom Expense Categories | Trần Viết Bảo | implemented | 5 | 5 | Yes |
| UC 2.5 | Manage Workspace Members and Roles | Hoàng Đức Thịnh | implemented | 5 | 5 | Yes |
| UC 2.6 | Calculate Optimal Debt Settlement | Trần Viết Bảo | implemented | 5 | 5 | Yes |
| UC 2.7 | View Profile Information | Lê Trần Quang Huy | implemented | 5 | 5 | Yes |
| UC 2.8 | Update Profile Information | Lê Trần Quang Huy | implemented | 5 | 5 | Yes |
| UC 2.9 | Create Workspace and Trip | Diệp Minh Khánh Tuân | implemented | 5 | 5 | Yes |
| UC 2.10 | Manage Interactive Planner | Diệp Minh Khánh Tuân | implemented | 5 | 5 | Yes |
| UC 2.11 | Manage Shared Expenses | Trần Viết Bảo | implemented | 5 | 5 | Yes |
| UC 2.12 | View Interactive Trip Map | Diệp Minh Khánh Tuân | implemented | 5 | 5 | Yes |
| UC 2.13 | Receive Weather Alerts | Diệp Minh Khánh Tuân | implemented | 5 | 5 | Yes |
| UC 2.14 | Receive Notifications | Hoàng Đức Thịnh | implemented | 5 | 5 | Yes |
| UC 2.15 | Generate AI Itinerary | Hoàng Đức Thịnh | implemented | 5 | 4 | No |
| UC 2.16 | Import AI Generated Itinerary | Hoàng Đức Thịnh | implemented | 5 | 5 | Yes |
| UC 2.17 | Collaborate via In App Commenting | Hoàng Đức Thịnh | implemented | 5 | 5 | Yes |
| UC 2.18 | Export Trip | Hoàng Đức Thịnh | implemented | 5 | 5 | Yes |
| UC 2.19 | Import Trip from JSON File | Hoàng Đức Thịnh | implemented | 5 | 5 | Yes |
| UC 2.20 | Log Out | Lê Trần Quang Huy | implemented | 5 | 5 | Yes |
| UC 2.21 | Delete Account | Lê Trần Quang Huy | implemented | 5 | 5 | Yes |
| UC 2.22 | Leave Trip and Transfer Leader Role | Hoàng Đức Thịnh | implemented | 5 | 5 | Yes |
| UC 2.23 | Mark Debt as Settled | Trần Viết Bảo | implemented | 5 | 5 | Yes |
| UC 2.24 | Join Trip via Invite Link, QR Code and Email Invitation | Hoàng Đức Thịnh | implemented | 5 | 5 | Yes |
| UC 2.25 | Configure Discord Webhook and Trip Notification Settings | Hoàng Đức Thịnh | implemented | 5 | 5 | Yes |
