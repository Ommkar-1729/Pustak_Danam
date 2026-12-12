let currentCustomerId = "";
let borrowedBookIds = new Set();

const searchInput = document.getElementById("book-search-input");

function getSearchQuery() {
    return searchInput ? searchInput.value.trim() : "";
}

async function loadLoggedInCustomer() {
    const { data: { user }, error: authError } = await supabaseClient.auth.getUser();

    if (authError || !user) {
        window.location.href = "index.html";
        return null;
    }

    const { data: customer, error } = await supabaseClient
        .from("customer")
        .select("*")
        .eq("user_id", user.id)
        .single();

    if (error || !customer) {
        await supabaseClient.auth.signOut();
        alert("No customer profile linked to this account.");
        window.location.href = "index.html";
        return null;
    }

    if (customer.is_active === false) {
        await supabaseClient.auth.signOut();
        alert("Your account is currently inactive. Please contact the library manager.");
        window.location.href = "index.html";
        return null;
    }

    return customer;
}

function highlightText(text, query, color) {
    if (!query || !text) return text;
    const escaped = query.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    const regex = new RegExp(`(${escaped})`, 'gi');
    const bgColor = color === 'yellow' ? '#ffeb3b' : '#ffc0cb';
    return String(text).replace(
        regex,
        `<mark style="background-color: ${bgColor} !important; color: #000 !important; padding: 0 2px; border-radius: 2px;">$1</mark>`
    );
}

const backBtn = document.getElementById("back-to-login-btn");
if (backBtn) {
    backBtn.addEventListener("click", async () => {
        await supabaseClient.auth.signOut();
        window.location.href = "index.html";
    });
}

document.addEventListener("DOMContentLoaded", async () => {
    const customer = await loadLoggedInCustomer();
    if (!customer) return;

    currentCustomerId = customer.customer_id;

    const idDisplay = document.getElementById("Customer_id_display");
    const nameEl = document.getElementById("customer-name");
    const emailEl = document.getElementById("customer-email");
    const phoneEl = document.getElementById("customer-phone");
    const photoEl = document.getElementById("customer-photo");

    if (idDisplay) idDisplay.textContent = currentCustomerId;
    if (nameEl) nameEl.textContent = customer.customer_name || "N/A";
    if (emailEl) emailEl.textContent = customer.email_id || "N/A";
    if (phoneEl) phoneEl.textContent = customer.contact || "N/A";
    if (photoEl) photoEl.src = customer.photo || "images/Omkar.jpeg";

    if (searchInput) {
        searchInput.value = "";
        searchInput.addEventListener("input", async (e) => {
            const queryVal = e.target.value.trim();
            categoryOffsets.english = 0;
            categoryOffsets.hindi = 0;
            categoryOffsets.gujarati = 0;
            await fetchAndRenderBooks(queryVal);
        });
    }

    await fetchAndRenderBorrowedBooks(currentCustomerId);
    await fetchAndRenderBooks("");

    supabaseClient
        .channel('library-realtime-sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'book' }, () => {
            fetchAndRenderBooks(getSearchQuery());
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'customer' }, () => {
            fetchCustomerDetails(currentCustomerId);
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'transaction' }, () => {
            fetchAndRenderBooks(getSearchQuery());
            fetchAndRenderBorrowedBooks(currentCustomerId);
        })
        .subscribe();
});

async function fetchCustomerDetails(customerId) {
    try {
        const { data: customerData, error: customerError } = await supabaseClient
            .from('customer')
            .select('customer_name, email_id, contact, photo, is_active')
            .eq('customer_id', customerId)
            .single();

        if (customerError) throw customerError;

        if (customerData) {
            if (customerData.is_active === false) {
                await supabaseClient.auth.signOut();
                alert("Your account has been deactivated by the library manager.");
                window.location.href = "index.html";
                return;
            }

            const idDisplay = document.getElementById("Customer_id_display");
            const nameEl = document.getElementById("customer-name");
            const emailEl = document.getElementById("customer-email");
            const phoneEl = document.getElementById("customer-phone");
            const photoEl = document.getElementById("customer-photo");

            if (idDisplay) idDisplay.textContent = customerId;
            if (nameEl) nameEl.textContent = customerData.customer_name || "N/A";
            if (emailEl) emailEl.textContent = customerData.email_id || "N/A";
            if (phoneEl) phoneEl.textContent = customerData.contact || "N/A";
            if (photoEl) photoEl.src = customerData.photo || "images/Omkar.jpeg";
        }
    } catch (err) {
        console.error("Error fetching customer details:", err.message);
    }
}

async function fetchAndRenderBorrowedBooks(customerId) {
    try {
        // Fetch ALL borrowed transactions across the store so we know every unavailable book
        const { data: allBorrowedTx, error: txError } = await supabaseClient
            .from('transaction')
            .select('book_id, customer_id, status, borrow_date')
            .eq('status', 'borrowed');

        if (txError) throw txError;

        const container = document.getElementById('borrowed-books-container');
        if (!container) return;
        container.innerHTML = '';

        borrowedBookIds.clear();

        // Exclude every book currently borrowed by ANY user from the store list
        (allBorrowedTx || []).forEach(t => {
            if (t.book_id) {
                borrowedBookIds.add(String(t.book_id).trim());
            }
        });

        // Filter only the current customer's borrowed books to display in their top panel
        const userTransactions = (allBorrowedTx || []).filter(
            t => String(t.customer_id).trim() === String(customerId).trim()
        );

        if (userTransactions.length === 0) {
            container.innerHTML = '<p style="color: #666; font-style: italic;">No books currently borrowed.</p>';
            return;
        }

        const borrowDateMap = {};
        const userBookIds = [];
        userTransactions.forEach(t => {
            if (t.book_id) {
                const bId = String(t.book_id).trim();
                userBookIds.push(bId);
                borrowDateMap[bId] = t.borrow_date;
            }
        });

        const { data: books, error: bookError } = await supabaseClient
            .from('book')
            .select('*')
            .in('book_id', userBookIds);

        if (bookError) throw bookError;

        books.forEach(book => {
            const card = document.createElement('div');
            card.className = 'borrowed-card';
            card.style.backgroundColor = '#ffebee';
            card.style.padding = '10px';
            card.style.marginBottom = '10px';
            card.style.borderRadius = '6px';

            const bookIdStr = String(book.book_id).trim();
            const borrowDate = borrowDateMap[bookIdStr] || "N/A";

            let dueDateDisplay = "N/A";
            if (borrowDate !== "N/A") {
                const borrowDateObj = new Date(borrowDate);
                borrowDateObj.setDate(borrowDateObj.getDate() + 14);
                dueDateDisplay = borrowDateObj.toISOString().split('T')[0];
            }

            card.innerHTML = `
                <div>
                    <h4>${book.book_name}</h4>
                    <p>Author: ${book.author}</p>
                    <p>Category: ${book.category}</p>
                    <p class="book-price">Price: ₹${book.price}</p>
                    <p style="font-size: 12px; color: #333; margin-top: 6px;"><strong>Issued Date:</strong> ${borrowDate}</p>
                    <p style="font-size: 12px; color: #333;"><strong>Return Due Date:</strong> ${dueDateDisplay}</p>
                </div>
                <button disabled style="margin-top: 10px; width: 100%; padding: 6px; background-color: #e0e0e0; color: #666; border: none; border-radius: 4px; cursor: not-allowed;">
                    View Only
                </button>
            `;

            container.appendChild(card);
        });

    } catch (error) {
        console.error("Error fetching borrowed books:", error.message);
    }
}

async function fetchAndRenderBooks(searchQuery = "") {
    try {
        // 1. Get all book_ids currently marked 'borrowed' in transaction
        const { data: borrowedTx, error: txError } = await supabaseClient
            .from('transaction')
            .select('book_id')
            .eq('status', 'borrowed');

        if (txError) throw txError;

        const currentlyBorrowedIds = new Set(
            (borrowedTx || [])
                .map(t => t.book_id && String(t.book_id).trim())
                .filter(Boolean)
        );

        // 2. Fetch books matching search query
        let query = supabaseClient.from('book').select('*');

        if (searchQuery) {
            query = query.or(`book_name.ilike.%${searchQuery}%,author.ilike.%${searchQuery}%`);
        }

        const { data: books, error: bookError } = await query;
        if (bookError) throw bookError;

        // 3. Exclude any book whose book_id has status === 'borrowed'
        const availableBooks = (books || []).filter(
            book => !currentlyBorrowedIds.has(String(book.book_id).trim())
        );

        renderBooks(availableBooks, searchQuery);

    } catch (error) {
        console.error("Error fetching library books:", error.message);
    }
}

const categoryOffsets = {
    english: 0,
    hindi: 0,
    gujarati: 0
};

const BOOKS_PER_VIEW = 5;

function createBookCard(book, searchQuery) {
    const card = document.createElement('div');
    card.className = 'book-card';
    card.style.cssText = `
        background-color: #e8f5e9;
        padding: 10px;
        border-radius: 6px;
        flex: 0 0 calc((100% - 40px) / 5);
        min-width: 180px;
        box-sizing: border-box;
    `;

    const displayedTitle = highlightText(book.book_name, searchQuery, 'yellow');
    const displayedAuthor = highlightText(book.author, searchQuery, 'pink');

    card.innerHTML = `
        <div>
            <h4>${displayedTitle}</h4>
            <p>Author: ${displayedAuthor}</p>
            <p>Category: ${book.category}</p>
            <p class="book-price">Price: ₹${book.price}</p>
        </div>
        <button disabled style="margin-top: 10px; width: 100%; padding: 6px; background-color: #e0e0e0; color: #666; border: none; border-radius: 4px; cursor: not-allowed;">
            View Only
        </button>
    `;
    return card;
}

function renderBooks(books, searchQuery = "") {
    const engContainer = document.getElementById('eng-books');
    const hindiContainer = document.getElementById('hindi-books');
    const gujaratiContainer = document.getElementById('guj-books');

    [engContainer, hindiContainer, gujaratiContainer].forEach(c => {
        if (c) c.innerHTML = '';
    });

    if (!books || books.length === 0) {
        if (engContainer) engContainer.innerHTML = '<p style="color: #666; font-style: italic;">No books found.</p>';
        return;
    }

    const grouped = { english: [], hindi: [], gujarati: [] };

    books.forEach(book => {
        const category = String(book.category || '').toLowerCase().trim();
        if (category.includes('english') || category.includes('eng')) {
            grouped.english.push(book);
        } else if (category.includes('hindi') || category.includes('hin')) {
            grouped.hindi.push(book);
        } else if (category.includes('gujarati') || category.includes('guj')) {
            grouped.gujarati.push(book);
        }
    });

    function renderCategoryPanel(container, categoryKey) {
        if (!container) return;
        const list = grouped[categoryKey];

        // Clean up previous nav & viewport if re-rendering
        const parentWrapper = container.parentElement?.classList.contains('carousel-viewport')
            ? container.parentElement.parentNode
            : container.parentNode;

        const existingNav = parentWrapper?.querySelector(`.carousel-nav[data-cat="${categoryKey}"]`);
        if (existingNav) existingNav.remove();

        if (container.parentElement?.classList.contains('carousel-viewport')) {
            const viewport = container.parentElement;
            viewport.parentNode.insertBefore(container, viewport);
            viewport.remove();
        }

        if (!list || list.length === 0) {
            container.innerHTML = '<p style="color: #666; font-style: italic;">No books found.</p>';
            return;
        }

        const maxStart = Math.max(0, list.length - BOOKS_PER_VIEW);
        if (categoryOffsets[categoryKey] > maxStart) {
            categoryOffsets[categoryKey] = maxStart;
        }

        // Viewport clips overflowing cards; container acts as the sliding track
        const viewport = document.createElement('div');
        viewport.className = 'carousel-viewport';
        viewport.style.cssText = 'overflow: hidden; width: 100%;';

        container.parentNode.insertBefore(viewport, container);
        viewport.appendChild(container);

        container.style.cssText = `
            display: flex;
            gap: 10px;
            transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1);
            will-change: transform;
        `;

        list.forEach(book => {
            container.appendChild(createBookCard(book, searchQuery));
        });

        // Arrow toolbar above the book panel
        const navBar = document.createElement('div');
        navBar.className = 'carousel-nav';
        navBar.dataset.cat = categoryKey;
        navBar.style.cssText = `
            display: flex;
            justify-content: flex-end;
            align-items: center;
            gap: 8px;
            margin-bottom: 8px;
        `;

        const counter = document.createElement('span');
        counter.style.cssText = 'font-size: 12px; color: #555; margin-right: 4px;';

        const prevBtn = document.createElement('button');
        prevBtn.type = 'button';
        prevBtn.innerHTML = '&larr;';
        prevBtn.title = 'Previous books';

        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.innerHTML = '&rarr;';
        nextBtn.title = 'Next books';

        function styleArrow(btn) {
            btn.style.cssText = `
                padding: 4px 10px;
                border: 1px solid #ccc;
                border-radius: 4px;
                background-color: ${btn.disabled ? '#f0f0f0' : '#ffffff'};
                color: ${btn.disabled ? '#aaa' : '#222'};
                cursor: ${btn.disabled ? 'not-allowed' : 'pointer'};
                font-size: 15px;
                font-weight: bold;
            `;
        }

        function updateSlidePosition() {
            const start = categoryOffsets[categoryKey];
            const end = Math.min(start + BOOKS_PER_VIEW, list.length);

            // Each step shifts by 1 card width + 10px gap
            const firstCard = container.children[0];
            const stepPx = firstCard ? firstCard.getBoundingClientRect().width + 10 : 0;
            container.style.transform = `translateX(-${start * stepPx}px)`;

            counter.textContent = `${start + 1}–${end} of ${list.length}`;
            prevBtn.disabled = start <= 0;
            nextBtn.disabled = end >= list.length;
            styleArrow(prevBtn);
            styleArrow(nextBtn);
        }

        prevBtn.addEventListener('click', () => {
            if (categoryOffsets[categoryKey] > 0) {
                categoryOffsets[categoryKey] -= 1;
                updateSlidePosition();
            }
        });

        nextBtn.addEventListener('click', () => {
            if (categoryOffsets[categoryKey] < maxStart) {
                categoryOffsets[categoryKey] += 1;
                updateSlidePosition();
            }
        });

        window.addEventListener('resize', updateSlidePosition);

        navBar.appendChild(counter);
        navBar.appendChild(prevBtn);
        navBar.appendChild(nextBtn);
        viewport.parentNode.insertBefore(navBar, viewport);

        requestAnimationFrame(updateSlidePosition);
    }

    renderCategoryPanel(engContainer, 'english');
    renderCategoryPanel(hindiContainer, 'hindi');
    renderCategoryPanel(gujaratiContainer, 'gujarati');
}







// --- Profile Picture Edit, Drag-Crop & Supabase Save ---
(function setupProfilePhotoEditor() {
    const photoImg = document.getElementById("customer-photo");
    const editBtn = document.getElementById("edit-photo-btn");
    const fileInput = document.getElementById("profile-pic-input");
    const cropModal = document.getElementById("crop-modal");
    const cropCanvas = document.getElementById("crop-canvas");
    const cancelCropBtn = document.getElementById("cancel-crop");
    const saveCropBtn = document.getElementById("save-crop");

    if (!photoImg || !fileInput || !cropModal || !cropCanvas || !cancelCropBtn || !saveCropBtn) {
        return;
    }

    const ctx = cropCanvas.getContext("2d");
    let loadedImage = null;
    let imgX = 0;
    let imgY = 0;
    let imgScale = 1;
    let isDragging = false;
    let dragStartX = 0;
    let dragStartY = 0;

    function openFilePicker() {
        fileInput.click();
    }

    photoImg.addEventListener("click", openFilePicker);
    if (editBtn) {
        editBtn.addEventListener("click", openFilePicker);
    }

    function drawCropCanvas() {
        if (!loadedImage) return;
        const size = cropCanvas.width;
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(
            loadedImage,
            imgX,
            imgY,
            loadedImage.width * imgScale,
            loadedImage.height * imgScale
        );
    }

    function clampPosition() {
        if (!loadedImage) return;
        const size = cropCanvas.width;
        const drawnW = loadedImage.width * imgScale;
        const drawnH = loadedImage.height * imgScale;

        imgX = Math.min(0, Math.max(size - drawnW, imgX));
        imgY = Math.min(0, Math.max(size - drawnH, imgY));
    }

    fileInput.addEventListener("change", (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        if (!file.type.startsWith("image/")) {
            alert("Please select a valid image file.");
            return;
        }

        const reader = new FileReader();
        reader.onload = (event) => {
            const img = new Image();
            img.onload = () => {
                loadedImage = img;
                const size = cropCanvas.width;
                // Cover the 200x200 square completely
                imgScale = Math.max(size / img.width, size / img.height);
                imgX = (size - img.width * imgScale) / 2;
                imgY = (size - img.height * imgScale) / 2;

                drawCropCanvas();
                cropModal.style.display = "flex";
            };
            img.src = event.target.result;
        };
        reader.readAsDataURL(file);
    });

    // Mouse & Touch Drag Support on Canvas
    cropCanvas.addEventListener("mousedown", (e) => {
        isDragging = true;
        dragStartX = e.clientX - imgX;
        dragStartY = e.clientY - imgY;
    });

    window.addEventListener("mousemove", (e) => {
        if (!isDragging) return;
        imgX = e.clientX - dragStartX;
        imgY = e.clientY - dragStartY;
        clampPosition();
        drawCropCanvas();
    });

    window.addEventListener("mouseup", () => {
        isDragging = false;
    });

    cropCanvas.addEventListener("touchstart", (e) => {
        if (e.touches.length !== 1) return;
        isDragging = true;
        dragStartX = e.touches[0].clientX - imgX;
        dragStartY = e.touches[0].clientY - imgY;
    }, { passive: true });

    cropCanvas.addEventListener("touchmove", (e) => {
        if (!isDragging || e.touches.length !== 1) return;
        imgX = e.touches[0].clientX - dragStartX;
        imgY = e.touches[0].clientY - dragStartY;
        clampPosition();
        drawCropCanvas();
    }, { passive: true });

    cropCanvas.addEventListener("touchend", () => {
        isDragging = false;
    });

    function closeCropModal() {
        cropModal.style.display = "none";
        fileInput.value = "";
        loadedImage = null;
    }

    cancelCropBtn.addEventListener("click", closeCropModal);

    saveCropBtn.addEventListener("click", async () => {
        if (!loadedImage) return;

        const activeCustomerId = typeof currentCustomerId !== "undefined" ? currentCustomerId : "";

        if (!activeCustomerId) {
            alert("Customer profile not loaded.");
            return;
        }

        // Support whichever Supabase variable name customer.js uses
        const db = typeof supabaseClient !== "undefined" ? supabaseClient : supabase;

        saveCropBtn.disabled = true;
        saveCropBtn.textContent = "Saving...";

        try {
            const blob = await new Promise((resolve) =>
                cropCanvas.toBlob(resolve, "image/jpeg", 0.9)
            );
            if (!blob) throw new Error("Failed to create cropped image.");

            const filePath = `${activeCustomerId}-${Date.now()}.jpg`;

            // 1. Upload to Supabase Storage bucket 'customer-photos'
            const { error: uploadError } = await db.storage
                .from("customer-photos")
                .upload(filePath, blob, {
                    contentType: "image/jpeg",
                    upsert: true
                });

            if (uploadError) throw uploadError;

            // 2. Get public URL
            const { data: urlData } = db.storage
                .from("customer-photos")
                .getPublicUrl(filePath);

            const publicUrl = urlData?.publicUrl;
            if (!publicUrl) throw new Error("Could not retrieve public URL.");

            // 3. Save URL into customer.photo column
            const { error: updateError } = await db
                .from("customer")
                .update({ photo: publicUrl })
                .eq("customer_id", activeCustomerId);

            if (updateError) throw updateError;

            // 4. Update displayed image immediately
            photoImg.src = publicUrl;
            closeCropModal();
            alert("Profile photo saved!");
        } catch (err) {
            console.error("Error saving cropped photo:", err.message);
            alert("Failed to save photo: " + err.message);
        } finally {
            saveCropBtn.disabled = false;
            saveCropBtn.textContent = "Crop & Save";
        }
    });
})();

