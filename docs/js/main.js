/**
 * Nexus-DevFlow UI Engine
 * Lightweight Vanilla JavaScript Interactions, Real-Time Search & Docs QoL
 */

document.addEventListener('DOMContentLoaded', () => {
  // 1. Copy to Clipboard Helper + Hero Copy Buttons
  const copyTextWithFeedback = async (text, onCopied, onFallback) => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        onCopied();
        return;
      }
      throw new Error('Clipboard API unavailable');
    } catch {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(textarea);
        if (ok) {
          onCopied();
          return;
        }
      } catch {
        // fall through to fallback label
      }
      onFallback();
    }
  };

  document.querySelectorAll('[data-copy-command]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const command = btn.getAttribute('data-copy-command');
      const label = btn.querySelector('[data-copy-label]');
      if (!command) return;

      const defaultLabel = label?.getAttribute('data-default-label') || label?.textContent || 'คัดลอก';
      copyTextWithFeedback(
        command,
        () => {
          if (label) {
            label.textContent = 'คัดลอกแล้ว';
            setTimeout(() => {
              label.textContent = defaultLabel;
            }, 1800);
          }
        },
        () => {
          if (label) {
            label.textContent = 'กด Ctrl+C';
            setTimeout(() => {
              label.textContent = defaultLabel;
            }, 1800);
          }
        }
      );
    });
  });

  // 2. QoL: Auto Copy Button on Every Documentation Code Block
  document.querySelectorAll('.docs-prose pre').forEach((pre) => {
    if (pre.closest('.docs-code-wrap')) return;
    const wrapper = document.createElement('div');
    wrapper.className = 'docs-code-wrap';
    pre.parentNode?.insertBefore(wrapper, pre);
    wrapper.appendChild(pre);

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'docs-code-copy';
    copyBtn.setAttribute('aria-label', 'คัดลอกโค้ด');
    copyBtn.textContent = 'คัดลอก';
    copyBtn.addEventListener('click', () => {
      const code = pre.querySelector('code')?.textContent ?? pre.textContent ?? '';
      copyTextWithFeedback(
        code.trimEnd(),
        () => {
          copyBtn.dataset.copied = 'true';
          copyBtn.textContent = 'คัดลอกแล้ว ✓';
          setTimeout(() => {
            delete copyBtn.dataset.copied;
            copyBtn.textContent = 'คัดลอก';
          }, 1800);
        },
        () => {
          copyBtn.textContent = 'Ctrl+C';
          setTimeout(() => {
            copyBtn.textContent = 'คัดลอก';
          }, 1800);
        }
      );
    });
    wrapper.appendChild(copyBtn);
  });

  // 3. QoL: Heading Anchor Links
  document.querySelectorAll('.docs-prose section[id] > h2, .docs-step[id] h3').forEach((heading) => {
    const container = heading.closest('[id]');
    const id = container?.getAttribute('id');
    if (!id || heading.querySelector('.docs-anchor')) return;
    const anchor = document.createElement('a');
    anchor.className = 'docs-anchor';
    anchor.href = `#${id}`;
    anchor.setAttribute('aria-label', `ลิงก์ไปยังหัวข้อ ${heading.textContent?.trim() || id}`);
    anchor.textContent = '#';
    heading.appendChild(anchor);
  });

  // 4. Landing Page Mobile Menu Toggle
  const header = document.querySelector('[data-site-header]');
  const menuToggle = document.querySelector('[data-site-menu]');
  const navigation = document.querySelector('#site-navigation');

  if (menuToggle && header) {
    menuToggle.addEventListener('click', () => {
      const isOpen = header.getAttribute('data-open') === 'true';
      header.setAttribute('data-open', String(!isOpen));
      menuToggle.setAttribute('aria-expanded', String(!isOpen));
    });
  }

  if (navigation && header && menuToggle) {
    navigation.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        header.setAttribute('data-open', 'false');
        menuToggle.setAttribute('aria-expanded', 'false');
      });
    });
  }

  // 5. Documentation Mobile Sidebar Drawer, Active Auto-Scroll & Quick Filter
  const docsMenuBtn = document.querySelector('[data-docs-menu]');
  const docsSidebar = document.querySelector('[data-docs-sidebar]');
  const sidebarFilter = document.querySelector('[data-sidebar-filter]');

  if (docsMenuBtn && docsSidebar) {
    docsMenuBtn.addEventListener('click', () => {
      const isOpen = docsSidebar.classList.toggle('open');
      docsMenuBtn.setAttribute('aria-expanded', String(isOpen));
      document.body.classList.toggle('menu-open', isOpen);
    });

    docsSidebar.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        docsSidebar.classList.remove('open');
        docsMenuBtn.setAttribute('aria-expanded', 'false');
        document.body.classList.remove('menu-open');
      });
    });
  }

  if (docsSidebar) {
    const activeLink = docsSidebar.querySelector('.docs-nav-link.active');
    if (activeLink && typeof activeLink.scrollIntoView === 'function') {
      activeLink.scrollIntoView({ block: 'nearest' });
    }
  }

  if (sidebarFilter && docsSidebar) {
    const groups = Array.from(docsSidebar.querySelectorAll('.docs-nav-group'));
    sidebarFilter.addEventListener('input', () => {
      const q = sidebarFilter.value.trim().toLowerCase();
      groups.forEach((group) => {
        const links = Array.from(group.querySelectorAll('.docs-nav-link'));
        let visibleCount = 0;
        links.forEach((link) => {
          const text = (link.textContent || '').toLowerCase();
          const href = (link.getAttribute('href') || '').toLowerCase();
          const match = !q || text.includes(q) || href.includes(q);
          link.style.display = match ? '' : 'none';
          if (match) visibleCount++;
        });
        group.style.display = visibleCount > 0 ? '' : 'none';
      });
    });
  }

  // 6. Instant Documentation Search (⌘K / Ctrl+K / `/`) with Offline Fallback & Arrow Navigation
  const searchDialog = document.querySelector('[data-search-dialog]');
  const searchInput = document.querySelector('[data-search-input]');
  const searchResults = document.querySelector('[data-search-results]');
  let searchIndexData = Array.isArray(window.__DEVFLOW_SEARCH_INDEX__)
    ? window.__DEVFLOW_SEARCH_INDEX__
    : [];
  let selectedResultIndex = -1;

  const getRootPrefix = () => {
    const scriptTag = document.querySelector('script[src*="main.js"]');
    if (scriptTag) {
      const src = scriptTag.getAttribute('src') || '';
      return src.replace(/js\/main\.js(\?.*)?$/, '');
    }
    return '';
  };

  const renderResultSelection = () => {
    if (!searchResults) return;
    const links = Array.from(searchResults.querySelectorAll('a'));
    links.forEach((link, idx) => {
      const isSelected = idx === selectedResultIndex;
      link.classList.toggle('is-selected', isSelected);
      link.setAttribute('aria-selected', String(isSelected));
      if (isSelected && typeof link.scrollIntoView === 'function') {
        link.scrollIntoView({ block: 'nearest' });
      }
    });
  };

  const openSearch = async () => {
    if (!searchDialog) return;
    if (!searchDialog.open) {
      searchDialog.showModal();
    }
    if (searchInput) {
      searchInput.focus();
      searchInput.select();
    }

    if (searchIndexData.length === 0) {
      try {
        const rootPrefix = getRootPrefix();
        const indexPath = `${rootPrefix}docs-search.json`;
        const res = await fetch(indexPath);
        if (res.ok) {
          searchIndexData = await res.json();
        }
      } catch {
        if (searchResults && searchIndexData.length === 0) {
          searchResults.innerHTML = '<p>ระบบค้นหาไม่พร้อมใช้งานชั่วคราว สามารถเลือกอ่านตามหมวดหมู่ได้ที่เมนูด้านซ้าย</p>';
        }
      }
    }
  };

  const closeSearch = () => {
    if (searchDialog && searchDialog.open) searchDialog.close();
    selectedResultIndex = -1;
  };

  const handleSearchInput = (e) => {
    if (!searchResults) return;
    const query = e.target.value.toLowerCase().trim();
    selectedResultIndex = -1;
    if (!query) {
      searchResults.innerHTML = '<p>พิมพ์เพื่อค้นหาคำสั่ง คู่มือ และสถาปัตยกรรม...</p>';
      return;
    }

    const rootPrefix = getRootPrefix();
    const tokens = query.split(/\s+/).filter(Boolean);
    const matches = searchIndexData.filter((item) => {
      const corpus = `${item.title} ${item.description} ${item.section} ${(item.tags || []).join(' ')} ${item.slug || ''}`.toLowerCase();
      return tokens.every((token) => corpus.includes(token));
    }).slice(0, 12);

    if (matches.length === 0) {
      searchResults.innerHTML = '<p>ไม่พบคู่มือหรือคำสั่งที่ตรงกับคำค้นหาของคุณ</p>';
      return;
    }

    const isFileProtocol = window.location.protocol === 'file:';
    searchResults.innerHTML = matches.map((item) => {
      const baseHref = item.slug ? `${rootPrefix}${item.slug}/` : item.href;
      const targetHref = isFileProtocol && baseHref && baseHref.endsWith('/') ? `${baseHref}index.html` : baseHref;
      return `
      <a href="${targetHref}" role="option" aria-selected="false">
        <span class="docs-card-label" style="font-size:0.65rem; color:var(--blue-dark); text-transform:uppercase; letter-spacing:0.05em;">${item.section}</span>
        <strong style="margin-top:2px;">${item.title}</strong>
        <span>${item.description}</span>
      </a>
    `;
    }).join('');
    selectedResultIndex = 0;
    renderResultSelection();
  };

  document.querySelectorAll('[data-search-open]').forEach((btn) => {
    btn.addEventListener('click', openSearch);
  });

  document.querySelectorAll('[data-search-close]').forEach((btn) => {
    btn.addEventListener('click', closeSearch);
  });

  if (searchInput) {
    searchInput.addEventListener('input', handleSearchInput);
    searchInput.addEventListener('keydown', (e) => {
      if (!searchResults) return;
      const links = Array.from(searchResults.querySelectorAll('a'));
      if (links.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        selectedResultIndex = (selectedResultIndex + 1) % links.length;
        renderResultSelection();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        selectedResultIndex = selectedResultIndex <= 0 ? links.length - 1 : selectedResultIndex - 1;
        renderResultSelection();
      } else if (e.key === 'Enter' && selectedResultIndex >= 0 && links[selectedResultIndex]) {
        e.preventDefault();
        window.location.href = links[selectedResultIndex].href;
      }
    });
  }

  // Keyboard shortcuts: ⌘K / Ctrl+K, `/` (outside inputs), and Esc
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openSearch();
      return;
    }
    const activeTag = document.activeElement?.tagName;
    const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
    if (e.key === '/' && !isTyping && !e.metaKey && !e.ctrlKey && !e.altKey && searchDialog && !searchDialog.open) {
      e.preventDefault();
      openSearch();
      return;
    }
    if (e.key === 'Escape' && searchDialog && searchDialog.open) {
      closeSearch();
    }
  });

  if (searchDialog) {
    searchDialog.addEventListener('click', (e) => {
      if (e.target === searchDialog) {
        closeSearch();
      }
    });
  }

  // 7. 3D Dashboard Tilter Animation Trigger
  const tilter = document.querySelector('[data-dashboard-tilter]');
  if (tilter && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry && entry.isIntersecting) {
          tilter.setAttribute('data-active', 'true');
          observer.disconnect();
        }
      },
      { threshold: 0.35 }
    );
    observer.observe(tilter);
  }

  // 8. Smooth Anchor Scroll Spy, Reading Progress Bar & Back-to-Top Button
  const tocLinks = document.querySelectorAll('.docs-toc a');
  const progressBar = document.querySelector('[data-reading-progress]');
  const backToTopBtn = document.querySelector('[data-back-to-top]');
  const headings = [];

  if (tocLinks.length > 0) {
    tocLinks.forEach((link) => {
      const id = link.getAttribute('href')?.replace('#', '');
      if (id) {
        const el = document.getElementById(id);
        if (el) headings.push({ el, link });
      }
    });
  }

  const updateScrollUi = () => {
    const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
    const docHeight = document.documentElement.scrollHeight - window.innerHeight;

    if (progressBar) {
      const pct = docHeight > 0 ? Math.min(100, Math.max(0, (scrollTop / docHeight) * 100)) : 0;
      progressBar.style.width = `${pct.toFixed(1)}%`;
    }

    if (backToTopBtn) {
      backToTopBtn.hidden = scrollTop < 360;
    }

    if (headings.length > 0) {
      let currentActive = null;
      for (const item of headings) {
        const rect = item.el.getBoundingClientRect();
        if (rect.top <= 140) {
          currentActive = item.link;
        }
      }
      tocLinks.forEach((l) => l.classList.remove('active'));
      if (currentActive) {
        currentActive.classList.add('active');
      }
    }
  };

  if (backToTopBtn) {
    backToTopBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  window.addEventListener('scroll', updateScrollUi, { passive: true });
  updateScrollUi();
});
