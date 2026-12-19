# CodeAlpha – Backend Development Internship

**Student ID:** CA/DF1/508665  
**Domain:** Backend Development  
**Role:** Backend Development Intern  

---

## Overview

This repository contains the projects completed during my Backend Development Internship at **CodeAlpha**. These projects focus on developing functional web applications, building RESTful APIs, managing databases, implementing authentication, and handling real-world backend operations.

## Projects Completed

| Task | Project | Status |
|------|---------|--------|
| Task 1 | URL Shortener | Completed |
| Task 2 | Event Registration System | Completed |
| Task 3 | Restaurant Management System | Completed |

---

## Task 1: URL Shortener

### Description

The URL Shortener is a web application designed to convert long and complex URLs into short, unique, and easily shareable links. The application uses Node.js and Express.js to handle backend requests and SQLite to store and manage original URLs along with their generated short codes.

When a user accesses a shortened URL, the system retrieves the corresponding original URL from the database and automatically redirects the user to the destination.

### Key Features

- Generate short URLs from long web addresses.
- Generate unique short codes.
- Copy and share shortened URLs easily.
- Automatically redirect users to original URLs.
- Store and retrieve URL records using SQLite.
- Simple and user-friendly interface.

### Technologies Used

- Node.js
- Express.js
- SQLite
- HTML, CSS and JavaScript

---

## Task 2: Event Registration System – Gather

### Description

**Gather** is a web-based event registration system that allows users to discover upcoming events, explore event details, reserve free spots, and manage their registrations through a centralized platform.

The application includes user authentication, requiring users to create an account using their email address and password before registering for an event. Registered users can view and cancel their event registrations, providing a convenient and organized event management experience.

### Key Features

- User account creation and login.
- Email and password-based authentication.
- Discover upcoming events.
- View detailed event information.
- Register for events and reserve free spots.
- View and manage personal registrations.
- Cancel existing event registrations.
- User-friendly event registration interface.

### Access Requirements

Users must create an account and log in using their registered email address and password to register for events and manage their registrations.

---

## Task 3: Restaurant Management System – Saffron House

### Description

**Saffron House** is a comprehensive web-based restaurant management system developed using Express.js and SQLite. It is designed to simplify restaurant operations by integrating order processing, table reservations, menu management, inventory tracking, and sales reporting into a centralized dashboard.

The system automatically checks table availability before confirming reservations and deducts the required ingredients from inventory when orders are placed. It also provides daily sales reports and low-stock alerts to support efficient restaurant management.

### Key Features

- Centralized restaurant management dashboard.
- Create and manage customer orders.
- Table reservation and availability checking.
- Menu item management.
- Ingredient and inventory tracking.
- Automatic inventory deduction during order placement.
- Daily sales reports.
- Low-stock inventory alerts.
- Admin token-based access control.

### Technologies Used

- Node.js
- Express.js
- SQLite
- HTML, CSS and JavaScript
- Environment Variables (.env)

### Admin Access

The application requires an admin token for authorized access.

The admin token is configured in the `.env` file within the project environment. Configure the required environment variable before accessing the management dashboard.

**Security Note:** The `.env` file contains sensitive configuration information and should not be uploaded to GitHub. Use a `.env.example` file to provide configuration instructions without exposing actual credentials.

---

## Skills and Knowledge Gained

Throughout this internship, I gained practical experience in:

- Backend web application development.
- RESTful API design and implementation.
- Database design and management.
- CRUD operations.
- User authentication and access control.
- Server-side programming.
- Request and response handling.
- Environment variable configuration.
- Business logic implementation.
- Frontend and backend integration.
- Git and GitHub version control.

---

## Internship Details

- **Organization:** CodeAlpha
- **Domain:** Backend Development
- **Role:** Backend Development Intern
- **Total Tasks Completed:** 3
- **Project Status:** Completed

---

## Conclusion

This internship provided valuable hands-on experience in backend development by allowing me to build practical applications that address real-world requirements. Through these projects, I strengthened my understanding of server-side development, database management, authentication, API development, and application security.

---

## Acknowledgement

I would like to thank **CodeAlpha** for providing this internship opportunity and enabling me to enhance my technical knowledge and practical backend development skills.

---

**Developed as part of the CodeAlpha Backend Development Internship.**
